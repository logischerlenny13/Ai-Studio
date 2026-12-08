import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  ALL_PROVIDER_IDS,
  DEFAULT_MDM_POLICY,
  PROVIDER_CATALOG,
  PROVIDER_MAP,
} from './src/shared/providers.ts';
import { redactDlpText, scanDlpText } from './src/shared/dlp.ts';
import type {
  AuditLogEntry,
  ChatImageAttachment,
  DlpMode,
  MdmPolicy,
  ProviderId,
  ProviderRuntimeState,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral in-memory key for AES-256-GCM encryption of user-provided session keys in RAM
const VAULT_SECRET = crypto.randomBytes(32);

interface EncryptedSecret {
  iv: string;
  tag: string;
  data: string;
}

function encryptSecret(plaintext: string): EncryptedSecret {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_SECRET, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    data: encrypted.toString('hex'),
  };
}

function decryptSecret(payload: EncryptedSecret): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    VAULT_SECRET,
    Buffer.from(payload.iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.data, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function maskApiKey(key: string): string {
  const clean = key.trim();
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 5)}••••${clean.slice(-4)}`;
}

function getEnvApiKey(providerId: ProviderId): string | null {
  const envMap: Partial<Record<ProviderId, string | undefined>> = {
    gemini: process.env.GEMINI_API_KEY,
    openai: process.env.OPENAI_API_KEY,
    anthropic: process.env.ANTHROPIC_API_KEY,
    mistral: process.env.MISTRAL_API_KEY,
    openrouter: process.env.OPENROUTER_API_KEY,
    groq: process.env.GROQ_API_KEY,
    xai: process.env.XAI_API_KEY,
    deepseek: process.env.DEEPSEEK_API_KEY,
    perplexity: process.env.PERPLEXITY_API_KEY,
  };
  const raw = envMap[providerId]?.trim();
  if (!raw || raw === 'MY_GEMINI_API_KEY') return null;
  return raw;
}

interface SessionProviderConfig {
  enabled: boolean;
  encryptedKey: EncryptedSecret | null;
  keyPreview: string | null;
  selectedModel: string;
  selectedImageModel: string | null;
  customBaseUrl: string;
  lastTestedAt: string | null;
  lastLatencyMs: number | null;
  connectionStatus: 'unconfigured' | 'ready' | 'verified' | 'error';
  lastError: string | null;
}

interface GatewaySession {
  id: string;
  tokenHash: string;
  createdAt: number;
  lastActiveAt: number;
  providers: Record<ProviderId, SessionProviderConfig>;
  policy: MdmPolicy;
  auditLogs: AuditLogEntry[];
}

const sessions = new Map<string, GatewaySession>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createInitialProviderConfigs(): Record<ProviderId, SessionProviderConfig> {
  const record = {} as Record<ProviderId, SessionProviderConfig>;
  for (const def of PROVIDER_CATALOG) {
    record[def.id] = {
      enabled: false,
      encryptedKey: null,
      keyPreview: null,
      selectedModel: def.defaultTextModel,
      selectedImageModel: def.defaultImageModel ?? null,
      customBaseUrl: '',
      lastTestedAt: null,
      lastLatencyMs: null,
      connectionStatus: 'unconfigured',
      lastError: null,
    };
  }
  return record;
}

function createSession(): { token: string; session: GatewaySession } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = Date.now();
  const session: GatewaySession = {
    id: `rel_${crypto.randomBytes(6).toString('hex')}`,
    tokenHash,
    createdAt: now,
    lastActiveAt: now,
    providers: createInitialProviderConfigs(),
    policy: {
      ...DEFAULT_MDM_POLICY,
      allowedProviders: [...DEFAULT_MDM_POLICY.allowedProviders],
    },
    auditLogs: [],
  };
  sessions.set(tokenHash, session);
  return { token, session };
}

// Periodically prune expired sessions
setInterval(() => {
  const cutoff = Date.now() - SESSION_TTL_MS;
  for (const [key, sess] of sessions.entries()) {
    if (sess.lastActiveAt < cutoff) {
      sessions.delete(key);
    }
  }
}, 1000 * 60 * 15).unref();

function serializeProviders(session: GatewaySession): ProviderRuntimeState[] {
  return PROVIDER_CATALOG.map((def) => {
    const cfg = session.providers[def.id];
    const hasServerEnvKey = Boolean(getEnvApiKey(def.id));
    const hasEffectiveServerKey = session.policy.allowServerFallback && hasServerEnvKey;
    const hasUserKey = Boolean(cfg.encryptedKey);
    return {
      id: def.id,
      enabled: cfg.enabled,
      hasUserKey,
      hasServerEnvKey,
      keyPreview: cfg.keyPreview,
      selectedModel: cfg.selectedModel,
      selectedImageModel: cfg.selectedImageModel,
      customBaseUrl: cfg.customBaseUrl,
      lastTestedAt: cfg.lastTestedAt,
      lastLatencyMs: cfg.lastLatencyMs,
      connectionStatus:
        !hasUserKey && !hasEffectiveServerKey ? 'unconfigured' : cfg.connectionStatus,
      lastError: cfg.lastError,
    };
  });
}

function appendAuditLog(
  session: GatewaySession,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
): AuditLogEntry {
  const item: AuditLogEntry = {
    id: `aud_${crypto.randomBytes(5).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  session.auditLogs.unshift(item);
  if (session.auditLogs.length > 250) {
    session.auditLogs.length = 250;
  }
  return item;
}

function isValidProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && ALL_PROVIDER_IDS.includes(value as ProviderId);
}

// Strict SSRF check for user-provided custom OpenAI-compatible HTTPS endpoints
function validateCustomEndpointUrl(rawUrl: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: true, normalized: '' };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Ungültige URL-Syntax für den eigenen Endpunkt.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Eigene Endpunkte müssen aus Sicherheitsgründen HTTPS verwenden.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { valid: false, error: 'Lokale oder interne Hostnamen sind aus Sicherheitsgründen blockiert.' };
  }

  const ipType = net.isIP(host);
  if (ipType === 4) {
    const parts = host.split('.').map(Number);
    const isPrivate =
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168);
    if (isPrivate) {
      return { valid: false, error: 'Private oder Link-Local IP-Adressen sind blockiert.' };
    }
  } else if (ipType === 6) {
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80') || host === '::1') {
      return { valid: false, error: 'Private IPv6-Adressen sind blockiert.' };
    }
  }

  // Strip trailing slash for clean path joining
  const normalized = parsed.toString().replace(/\/+$/, '');
  return { valid: true, normalized };
}

function resolveProviderApiKey(session: GatewaySession, providerId: ProviderId): string | null {
  const cfg = session.providers[providerId];
  if (cfg.encryptedKey) {
    return decryptSecret(cfg.encryptedKey);
  }
  if (session.policy.allowServerFallback) {
    return getEnvApiKey(providerId);
  }
  return null;
}

function getOpenAICompatibleBaseUrl(providerId: ProviderId, customBaseUrl: string): string {
  switch (providerId) {
    case 'openai':
      return 'https://api.openai.com/v1';
    case 'mistral':
      return 'https://api.mistral.ai/v1';
    case 'openrouter':
      return 'https://openrouter.ai/api/v1';
    case 'groq':
      return 'https://api.groq.com/openai/v1';
    case 'xai':
      return 'https://api.x.ai/v1';
    case 'deepseek':
      return 'https://api.deepseek.com/v1';
    case 'perplexity':
      return 'https://api.perplexity.ai';
    case 'custom': {
      const check = validateCustomEndpointUrl(customBaseUrl);
      if (!check.valid || !check.normalized) {
        throw new Error(check.error || 'Kein gültiger HTTPS-Endpunkt hinterlegt.');
      }
      return check.normalized;
    }
    default:
      throw new Error(`Anbieter ${providerId} nutzt kein OpenAI-kompatibles Protokoll.`);
  }
}

function createGeminiClient(apiKey: string, apiVersion?: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'Unbekannter Server- oder Anbieterfehler.';
}

interface AuthedRequest extends Request {
  gatewaySession?: GatewaySession;
}

function requireSession(req: AuthedRequest, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sitzungstoken fehlt oder ist ungültig.' });
    return;
  }
  const token = auth.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Sitzungstoken fehlt.' });
    return;
  }
  const session = sessions.get(hashToken(token));
  if (!session) {
    res.status(401).json({ error: 'Sitzung abgelaufen. Bitte Seite neu verbinden.' });
    return;
  }
  session.lastActiveAt = Date.now();
  req.gatewaySession = session;
  next();
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));

// Security headers suitable for AI Studio iframe embedding (never X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// 0. Health check endpoint for Render.com / load balancers
app.get('/api/health', (_req, res) => {
  res.status(200).json({ ok: true });
});

// 1. Create ephemeral server-side session
app.post('/api/session', (req, res) => {
  const { token, session } = createSession();
  const origin = process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
    ? process.env.APP_URL
    : `${req.protocol}://${req.get('host')}`;

  res.json({
    token,
    state: {
      sessionId: session.id,
      providers: serializeProviders(session),
      policy: session.policy,
      auditLogs: session.auditLogs,
      serverRelayOrigin: origin,
    },
  });
});

// 2. Get current gateway state (never returns raw API keys)
app.get('/api/state', requireSession, (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const origin = process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
    ? process.env.APP_URL
    : `${req.protocol}://${req.get('host')}`;

  res.json({
    sessionId: session.id,
    providers: serializeProviders(session),
    policy: session.policy,
    auditLogs: session.auditLogs,
    serverRelayOrigin: origin,
  });
});

// 3. Configure provider key, toggle enablement, model, or custom HTTPS URL
app.post('/api/providers/configure', requireSession, (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const { providerId, apiKey, enabled, selectedModel, selectedImageModel, customBaseUrl } = req.body ?? {};

  if (!isValidProviderId(providerId)) {
    res.status(400).json({ error: 'Ungültiger KI-Anbieter.' });
    return;
  }

  const def = PROVIDER_MAP[providerId];
  const cfg = session.providers[providerId];

  if (typeof customBaseUrl === 'string' && def.supportsCustomUrl) {
    const check = validateCustomEndpointUrl(customBaseUrl);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    cfg.customBaseUrl = check.normalized ?? '';
  }

  if (typeof apiKey === 'string' && apiKey.trim().length > 0) {
    const trimmedKey = apiKey.trim();
    if (trimmedKey.length > 512) {
      res.status(400).json({ error: 'API-Schlüssel ist ungewöhnlich lang.' });
      return;
    }
    cfg.encryptedKey = encryptSecret(trimmedKey);
    cfg.keyPreview = maskApiKey(trimmedKey);
    cfg.connectionStatus = 'ready';
    cfg.lastError = null;
    if (typeof enabled !== 'boolean') {
      cfg.enabled = true;
    }
  }

  if (typeof enabled === 'boolean') {
    cfg.enabled = enabled;
  }

  if (typeof selectedModel === 'string' && selectedModel.trim().length > 0 && selectedModel.length <= 120) {
    cfg.selectedModel = selectedModel.trim();
  }

  if (typeof selectedImageModel === 'string' && selectedImageModel.trim().length > 0 && selectedImageModel.length <= 120) {
    cfg.selectedImageModel = selectedImageModel.trim();
  }

  res.json({
    providers: serializeProviders(session),
  });
});

// 4. Delete user-supplied API key for a provider
app.delete('/api/providers/:providerId/key', requireSession, (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const { providerId } = req.params;

  if (!isValidProviderId(providerId)) {
    res.status(400).json({ error: 'Ungültiger KI-Anbieter.' });
    return;
  }

  const cfg = session.providers[providerId];
  cfg.encryptedKey = null;
  cfg.keyPreview = null;
  cfg.lastError = null;
  cfg.lastTestedAt = null;
  cfg.lastLatencyMs = null;

  const hasEffectiveEnv = session.policy.allowServerFallback && Boolean(getEnvApiKey(providerId));
  if (!hasEffectiveEnv) {
    cfg.enabled = false;
    cfg.connectionStatus = 'unconfigured';
  } else {
    cfg.connectionStatus = 'ready';
  }

  res.json({
    providers: serializeProviders(session),
  });
});

// 5. Server-side connection health test (verifies key & server tunnel without browser egress)
app.post('/api/providers/test', requireSession, async (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const { providerId } = req.body ?? {};

  if (!isValidProviderId(providerId)) {
    res.status(400).json({ error: 'Ungültiger KI-Anbieter.' });
    return;
  }

  const apiKey = resolveProviderApiKey(session, providerId);
  const cfg = session.providers[providerId];
  const def = PROVIDER_MAP[providerId];

  if (!apiKey) {
    res.status(400).json({ error: `Für ${def.name} wurde noch kein API-Schlüssel hinterlegt.` });
    return;
  }

  const startedAt = Date.now();
  try {
    if (providerId === 'gemini') {
      const ai = createGeminiClient(apiKey);
      const response = await ai.models.generateContent({
        model: cfg.selectedModel || def.defaultTextModel,
        contents: 'Antworte exakt mit: OK',
      });
      if (!response.text) {
        throw new Error('Keine Antwort von Gemini erhalten.');
      }
    } else if (providerId === 'anthropic') {
      const upstream = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: cfg.selectedModel || def.defaultTextModel,
          max_tokens: 16,
          messages: [{ role: 'user', content: 'Antworte exakt mit: OK' }],
        }),
      });
      if (!upstream.ok) {
        const errBody = await upstream.text();
        throw new Error(`Anthropic HTTP ${upstream.status}: ${errBody.slice(0, 180)}`);
      }
    } else {
      const baseUrl = getOpenAICompatibleBaseUrl(providerId, cfg.customBaseUrl);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (providerId === 'openrouter') {
        headers['HTTP-Referer'] = process.env.APP_URL || 'https://relais-gateway.local';
        headers['X-Title'] = 'Relais Enterprise Gateway';
      }
      const upstream = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cfg.selectedModel || def.defaultTextModel,
          messages: [{ role: 'user', content: 'Antworte mit OK' }],
          max_tokens: 10,
        }),
      });
      if (!upstream.ok) {
        const errBody = await upstream.text();
        throw new Error(`${def.name} HTTP ${upstream.status}: ${errBody.slice(0, 180)}`);
      }
    }

    const latencyMs = Date.now() - startedAt;
    cfg.connectionStatus = 'verified';
    cfg.lastTestedAt = new Date().toISOString();
    cfg.lastLatencyMs = latencyMs;
    cfg.lastError = null;

    appendAuditLog(session, {
      action: 'provider_tested',
      providerId,
      model: cfg.selectedModel,
      status: 'ok',
      latencyMs,
      dlpFlags: [],
      summary: `Server-Relay zu ${def.name} erfolgreich verifiziert (${latencyMs} ms).`,
      relayRoute: `Browser → Relais-Server → ${def.endpointHost}`,
    });

    res.json({
      ok: true,
      latencyMs,
      providers: serializeProviders(session),
      auditLogs: session.auditLogs,
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = extractErrorMessage(err);
    cfg.connectionStatus = 'error';
    cfg.lastTestedAt = new Date().toISOString();
    cfg.lastLatencyMs = latencyMs;
    cfg.lastError = message;

    appendAuditLog(session, {
      action: 'provider_tested',
      providerId,
      model: cfg.selectedModel,
      status: 'error',
      latencyMs,
      dlpFlags: [],
      summary: `Verbindungstest zu ${def.name} fehlgeschlagen: ${message.slice(0, 140)}`,
      relayRoute: `Browser → Relais-Server → ${def.endpointHost}`,
    });

    res.status(502).json({
      ok: false,
      error: message,
      providers: serializeProviders(session),
      auditLogs: session.auditLogs,
    });
  }
});

// 6. Update MDM & Enterprise Policy
app.post('/api/mdm/policy', requireSession, (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const body = req.body ?? {};
  const next = { ...session.policy };

  if (typeof body.organizationName === 'string' && body.organizationName.trim().length > 0) {
    next.organizationName = body.organizationName.trim().slice(0, 80);
  }
  if (typeof body.deviceGroup === 'string' && body.deviceGroup.trim().length > 0) {
    next.deviceGroup = body.deviceGroup.trim().slice(0, 100);
  }
  if (typeof body.requireApproval === 'boolean') {
    next.requireApproval = body.requireApproval;
  }
  if (typeof body.enforceServerRelayOnly === 'boolean') {
    next.enforceServerRelayOnly = body.enforceServerRelayOnly;
  }
  if (typeof body.blockDirectPortalAccess === 'boolean') {
    next.blockDirectPortalAccess = body.blockDirectPortalAccess;
  }
  if (typeof body.zeroRetentionHeaders === 'boolean') {
    next.zeroRetentionHeaders = body.zeroRetentionHeaders;
  }
  if (['off', 'warn', 'redact', 'block'].includes(body.dlpMode)) {
    next.dlpMode = body.dlpMode as DlpMode;
  }
  if (Array.isArray(body.allowedProviders)) {
    const filtered = body.allowedProviders.filter((id: unknown): id is ProviderId => isValidProviderId(id));
    next.allowedProviders = Array.from(new Set(filtered));
  }
  if (typeof body.maxPromptLength === 'number' && Number.isFinite(body.maxPromptLength)) {
    next.maxPromptLength = Math.max(500, Math.min(64000, Math.round(body.maxPromptLength)));
  }
  if (typeof body.allowImageGeneration === 'boolean') {
    next.allowImageGeneration = body.allowImageGeneration;
  }
  if (typeof body.allowVoiceInput === 'boolean') {
    next.allowVoiceInput = body.allowVoiceInput;
  }
  if (typeof body.allowServerFallback === 'boolean') {
    next.allowServerFallback = body.allowServerFallback;
    for (const def of PROVIDER_CATALOG) {
      const cfg = session.providers[def.id];
      if (!cfg.encryptedKey) {
        const hasEnv = Boolean(getEnvApiKey(def.id));
        if (next.allowServerFallback && hasEnv) {
          cfg.enabled = true;
          if (cfg.connectionStatus === 'unconfigured') {
            cfg.connectionStatus = 'ready';
          }
        } else {
          cfg.enabled = false;
          cfg.connectionStatus = 'unconfigured';
        }
      }
    }
  }

  session.policy = next;

  appendAuditLog(session, {
    action: 'policy_updated',
    status: 'ok',
    dlpFlags: [],
    summary: `MDM-Richtlinie aktualisiert (Freigabe: ${next.requireApproval ? 'Pflicht' : 'Direkt'}, DLP: ${next.dlpMode}, Anbieter: ${next.allowedProviders.length}).`,
    relayRoute: 'Relais-Policy-Engine',
  });

  res.json({
    policy: session.policy,
    providers: serializeProviders(session),
    auditLogs: session.auditLogs,
  });
});

// 7. Record rejected prompt in Audit Log
app.post('/api/audit/reject', requireSession, (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const { providerId, mode, reason } = req.body ?? {};
  const validProvider = isValidProviderId(providerId) ? providerId : undefined;

  appendAuditLog(session, {
    action: 'request_rejected',
    providerId: validProvider,
    status: 'rejected',
    dlpFlags: [],
    summary:
      typeof reason === 'string' && reason.trim()
        ? reason.trim().slice(0, 180)
        : `${mode === 'image' ? 'Bildanfrage' : 'Textanfrage'} vor Übermittlung manuell abgelehnt.`,
    relayRoute: 'Freigabe-Warteschlange (Gestoppt)',
  });

  res.json({ auditLogs: session.auditLogs });
});

// 8. Server-side Multi-Provider Chat Relay (Text + Vision)
app.post('/api/relay/chat', requireSession, async (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const {
    providerId,
    model,
    prompt,
    history,
    attachments,
    systemInstruction,
  } = req.body ?? {};

  if (!isValidProviderId(providerId)) {
    res.status(400).json({ error: 'Ungültiger Zielanbieter.' });
    return;
  }
  if (typeof prompt !== 'string' || !prompt.trim()) {
    res.status(400).json({ error: 'Die Anfrage darf nicht leer sein.' });
    return;
  }

  const def = PROVIDER_MAP[providerId];
  const cfg = session.providers[providerId];

  // MDM Policy Checks
  if (!session.policy.allowedProviders.includes(providerId)) {
    appendAuditLog(session, {
      action: 'request_blocked',
      providerId,
      status: 'blocked',
      dlpFlags: ['MDM-Anbieter-Sperre'],
      summary: `Anfrage an ${def.name} durch MDM-Allowlist blockiert.`,
      relayRoute: 'MDM-Policy-Gate',
    });
    res.status(403).json({
      error: `${def.name} ist in der aktiven MDM-Richtlinie nicht freigegeben.`,
      auditLogs: session.auditLogs,
    });
    return;
  }

  if (!cfg.enabled) {
    res.status(403).json({
      error: `${def.name} ist derzeit deaktiviert. Bitte im Anbieter-Tresor freischalten.`,
    });
    return;
  }

  if (prompt.length > session.policy.maxPromptLength) {
    res.status(400).json({
      error: `Die Anfrage überschreitet das MDM-Limit von ${session.policy.maxPromptLength} Zeichen.`,
    });
    return;
  }

  const apiKey = resolveProviderApiKey(session, providerId);
  if (!apiKey) {
    res.status(400).json({
      error: `Für ${def.name} ist kein API-Schlüssel hinterlegt. Bitte im Bereich „Anbieter & Keys“ hinzufügen.`,
    });
    return;
  }

  // Server-Side DLP Enforcement
  let effectivePrompt = prompt.trim();
  const initialFindings = scanDlpText(effectivePrompt);
  const dlpLabels = initialFindings.map((f) => `${f.label} (${f.count})`);
  let dlpRedacted = false;

  if (initialFindings.length > 0) {
    if (session.policy.dlpMode === 'block') {
      appendAuditLog(session, {
        action: 'request_blocked',
        providerId,
        model: cfg.selectedModel,
        status: 'blocked',
        dlpFlags: dlpLabels,
        summary: `Anfrage wegen sensibler Daten (${dlpLabels.join(', ')}) durch DLP blockiert.`,
        relayRoute: 'Relais-DLP-Filter',
      });
      res.status(422).json({
        error: `DLP-Schutz aktiv: Anfrage enthält sensible Daten (${dlpLabels.join(', ')}) und wurde blockiert.`,
        dlpFindings: initialFindings,
        auditLogs: session.auditLogs,
      });
      return;
    }
    if (session.policy.dlpMode === 'redact') {
      const redacted = redactDlpText(effectivePrompt);
      effectivePrompt = redacted.text;
      dlpRedacted = true;
    }
  }

  const safeAttachments: ChatImageAttachment[] = Array.isArray(attachments)
    ? attachments
        .filter(
          (a: unknown): a is ChatImageAttachment =>
            Boolean(a) &&
            typeof (a as ChatImageAttachment).dataUrl === 'string' &&
            typeof (a as ChatImageAttachment).mimeType === 'string'
        )
        .slice(0, 4)
    : [];

  const safeHistory: { role: 'user' | 'assistant'; content: string }[] = Array.isArray(history)
    ? history
        .filter(
          (h: unknown): h is { role: 'user' | 'assistant'; content: string } =>
            Boolean(h) &&
            ((h as { role: string }).role === 'user' || (h as { role: string }).role === 'assistant') &&
            typeof (h as { content: unknown }).content === 'string'
        )
        .slice(-12)
    : [];

  const targetModel =
    typeof model === 'string' && model.trim() ? model.trim() : cfg.selectedModel || def.defaultTextModel;

  const baseSystemPrompt =
    typeof systemInstruction === 'string' && systemInstruction.trim()
      ? systemInstruction.trim()
      : 'Du bist ein präziser, hilfreicher KI-Assistent innerhalb des Relais Enterprise Gateways. Antworte klar, strukturiert und auf Deutsch, sofern der Nutzer nicht in einer anderen Sprache schreibt.';

  const startedAt = Date.now();

  try {
    let replyText = '';
    const returnedImages: { dataUrl: string; mimeType: string; prompt: string }[] = [];

    if (providerId === 'gemini') {
      const ai = createGeminiClient(apiKey);
      const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];

      for (const msg of safeHistory) {
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.content }],
        });
      }

      const userParts: Array<Record<string, unknown>> = [];
      for (const att of safeAttachments) {
        const parsed = parseDataUrl(att.dataUrl);
        if (parsed) {
          userParts.push({
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.base64,
            },
          });
        }
      }
      userParts.push({ text: effectivePrompt });
      contents.push({ role: 'user', parts: userParts });

      const response = await ai.models.generateContent({
        model: targetModel,
        contents,
        config: {
          systemInstruction: baseSystemPrompt,
        },
      });

      replyText = response.text ?? '';
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          returnedImages.push({
            dataUrl: `data:${mime};base64,${part.inlineData.data}`,
            mimeType: mime,
            prompt: effectivePrompt,
          });
        }
      }
    } else if (providerId === 'anthropic') {
      const messages = safeHistory.map((m) => ({
        role: m.role,
        content: m.content,
      })) as Array<{ role: 'user' | 'assistant'; content: unknown }>;

      const currentBlocks: Array<Record<string, unknown>> = [];
      for (const att of safeAttachments) {
        const parsed = parseDataUrl(att.dataUrl);
        if (parsed) {
          currentBlocks.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: parsed.mimeType,
              data: parsed.base64,
            },
          });
        }
      }
      currentBlocks.push({ type: 'text', text: effectivePrompt });
      messages.push({ role: 'user', content: currentBlocks });

      const upstream = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: targetModel,
          max_tokens: 4096,
          system: baseSystemPrompt,
          messages,
        }),
      });

      const data = await upstream.json().catch(() => null);
      if (!upstream.ok) {
        const errMsg = data?.error?.message || `Anthropic Fehler (HTTP ${upstream.status})`;
        throw new Error(errMsg);
      }

      const textParts = Array.isArray(data?.content)
        ? data.content
            .filter((b: { type?: string; text?: string }) => b.type === 'text' && typeof b.text === 'string')
            .map((b: { text: string }) => b.text)
        : [];
      replyText = textParts.join('\n').trim();
    } else {
      const baseUrl = getOpenAICompatibleBaseUrl(providerId, cfg.customBaseUrl);
      const messages: Array<{ role: string; content: unknown }> = [
        { role: 'system', content: baseSystemPrompt },
        ...safeHistory.map((m) => ({ role: m.role, content: m.content })),
      ];

      if (safeAttachments.length > 0 && def.capabilities.includes('vision')) {
        const contentParts: Array<Record<string, unknown>> = [
          { type: 'text', text: effectivePrompt },
        ];
        for (const att of safeAttachments) {
          if (att.dataUrl.startsWith('data:image/')) {
            contentParts.push({
              type: 'image_url',
              image_url: { url: att.dataUrl },
            });
          }
        }
        messages.push({ role: 'user', content: contentParts });
      } else {
        messages.push({ role: 'user', content: effectivePrompt });
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (providerId === 'openrouter') {
        headers['HTTP-Referer'] = process.env.APP_URL || 'https://relais-gateway.local';
        headers['X-Title'] = 'Relais Enterprise Gateway';
      }
      if (session.policy.zeroRetentionHeaders) {
        headers['X-Relais-Zero-Retention'] = 'true';
      }

      const upstream = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: targetModel,
          messages,
        }),
      });

      const data = await upstream.json().catch(() => null);
      if (!upstream.ok) {
        const errMsg =
          data?.error?.message ||
          data?.message ||
          `${def.name} Fehler (HTTP ${upstream.status})`;
        throw new Error(errMsg);
      }

      const choice = data?.choices?.[0]?.message?.content;
      if (typeof choice === 'string') {
        replyText = choice;
      } else if (Array.isArray(choice)) {
        replyText = choice
          .filter((p: { type?: string; text?: string }) => p.type === 'text' && typeof p.text === 'string')
          .map((p: { text: string }) => p.text)
          .join('\n');
      }
    }

    const latencyMs = Date.now() - startedAt;
    cfg.connectionStatus = 'verified';
    cfg.lastLatencyMs = latencyMs;
    cfg.lastError = null;

    appendAuditLog(session, {
      action: 'chat_sent',
      providerId,
      model: targetModel,
      status: 'ok',
      latencyMs,
      dlpFlags: dlpLabels,
      summary: `Textanfrage (${effectivePrompt.slice(0, 56)}${effectivePrompt.length > 56 ? '…' : ''}) über Server-Relay an ${def.name} zugestellt.`,
      relayRoute: `Browser → Relais-Server → ${def.endpointHost}`,
    });

    res.json({
      text: replyText || 'Keine Textantwort vom Modell erhalten.',
      images: returnedImages,
      providerId,
      providerName: def.name,
      model: targetModel,
      latencyMs,
      dlpRedacted,
      dlpFindings: initialFindings,
      effectivePrompt,
      providers: serializeProviders(session),
      auditLogs: session.auditLogs,
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = extractErrorMessage(err);
    cfg.connectionStatus = 'error';
    cfg.lastError = message;

    appendAuditLog(session, {
      action: 'chat_sent',
      providerId,
      model: targetModel,
      status: 'error',
      latencyMs,
      dlpFlags: dlpLabels,
      summary: `Fehler bei Anfrage an ${def.name}: ${message.slice(0, 140)}`,
      relayRoute: `Browser → Relais-Server → ${def.endpointHost}`,
    });

    res.status(502).json({
      error: message,
      providers: serializeProviders(session),
      auditLogs: session.auditLogs,
    });
  }
});

// 9. Server-side Image Generation Relay (Transfers Base64 directly through corporate server)
app.post('/api/relay/image', requireSession, async (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const { providerId, model, prompt, aspectRatio, referenceImage } = req.body ?? {};

  if (!session.policy.allowImageGeneration) {
    res.status(403).json({ error: 'Bildgenerierung ist in der aktuellen MDM-Richtlinie deaktiviert.' });
    return;
  }

  if (!isValidProviderId(providerId)) {
    res.status(400).json({ error: 'Ungültiger Bildanbieter.' });
    return;
  }
  if (typeof prompt !== 'string' || !prompt.trim()) {
    res.status(400).json({ error: 'Bitte eine Bildbeschreibung eingeben.' });
    return;
  }

  const def = PROVIDER_MAP[providerId];
  const cfg = session.providers[providerId];

  if (!def.capabilities.includes('image')) {
    res.status(400).json({
      error: `${def.name} unterstützt keine Bildgenerierung. Bitte Gemini, OpenAI (ChatGPT/DALL·E) oder xAI verwenden.`,
    });
    return;
  }

  if (!session.policy.allowedProviders.includes(providerId)) {
    appendAuditLog(session, {
      action: 'request_blocked',
      providerId,
      status: 'blocked',
      dlpFlags: ['MDM-Anbieter-Sperre'],
      summary: `Bildgenerierung über ${def.name} durch MDM-Richtlinie blockiert.`,
      relayRoute: 'MDM-Policy-Gate',
    });
    res.status(403).json({
      error: `${def.name} ist in der MDM-Richtlinie nicht erlaubt.`,
      auditLogs: session.auditLogs,
    });
    return;
  }

  if (!cfg.enabled) {
    res.status(403).json({ error: `${def.name} ist deaktiviert. Bitte zuerst freischalten.` });
    return;
  }

  const apiKey = resolveProviderApiKey(session, providerId);
  if (!apiKey) {
    res.status(400).json({
      error: `Für ${def.name} fehlt ein API-Schlüssel. Bitte im Anbieter-Tresor hinterlegen.`,
    });
    return;
  }

  let effectivePrompt = prompt.trim();
  const findings = scanDlpText(effectivePrompt);
  const dlpLabels = findings.map((f) => `${f.label} (${f.count})`);
  let dlpRedacted = false;

  if (findings.length > 0) {
    if (session.policy.dlpMode === 'block') {
      appendAuditLog(session, {
        action: 'request_blocked',
        providerId,
        status: 'blocked',
        dlpFlags: dlpLabels,
        summary: `Bildprompt wegen sensibler Daten (${dlpLabels.join(', ')}) blockiert.`,
        relayRoute: 'Relais-DLP-Filter',
      });
      res.status(422).json({
        error: `DLP-Schutz: Bildprompt enthält sensible Daten (${dlpLabels.join(', ')}) und wurde blockiert.`,
        auditLogs: session.auditLogs,
      });
      return;
    }
    if (session.policy.dlpMode === 'redact') {
      effectivePrompt = redactDlpText(effectivePrompt).text;
      dlpRedacted = true;
    }
  }

  const validAspect = ['1:1', '16:9', '4:3', '3:4', '9:16'].includes(aspectRatio)
    ? (aspectRatio as '1:1' | '16:9' | '4:3' | '3:4' | '9:16')
    : '1:1';

  const targetModel =
    typeof model === 'string' && model.trim()
      ? model.trim()
      : cfg.selectedImageModel || def.defaultImageModel || 'gemini-3.1-flash-lite-image';

  const startedAt = Date.now();

  try {
    const generatedImages: { dataUrl: string; mimeType: string; prompt: string; revisedPrompt?: string }[] = [];
    let captionText = '';

    if (providerId === 'gemini') {
      const ai = createGeminiClient(apiKey);
      const parts: Array<Record<string, unknown>> = [];

      if (typeof referenceImage === 'string' && referenceImage.startsWith('data:image/')) {
        const parsed = parseDataUrl(referenceImage);
        if (parsed) {
          parts.push({
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.base64,
            },
          });
        }
      }
      parts.push({ text: effectivePrompt });

      const imageConfig: Record<string, string> = {
        aspectRatio: validAspect,
      };
      if (targetModel === 'gemini-nano-banana-2.1' || targetModel === 'gemini-3-pro-image') {
        imageConfig.imageSize = '1K';
      }

      const response = await ai.models.generateContent({
        model: targetModel,
        contents: { parts },
        config: {
          imageConfig,
        },
      });

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          generatedImages.push({
            dataUrl: `data:${mime};base64,${part.inlineData.data}`,
            mimeType: mime,
            prompt: effectivePrompt,
          });
        } else if (part.text) {
          captionText += part.text;
        }
      }

      if (generatedImages.length === 0) {
        throw new Error(
          captionText.trim() ||
            'Das Gemini-Modell hat kein Bild zurückgegeben. Prüfe ggf. ob der hinterlegte Gemini API-Schlüssel Bildmodelle unterstützt.'
        );
      }
    } else {
      const baseUrl = getOpenAICompatibleBaseUrl(providerId, cfg.customBaseUrl);
      const sizeMap: Record<string, string> = {
        '1:1': '1024x1024',
        '16:9': '1792x1024',
        '4:3': '1024x1024',
        '3:4': '1024x1024',
        '9:16': '1024x1792',
      };

      const bodyPayload: Record<string, unknown> = {
        model: targetModel,
        prompt: effectivePrompt,
        n: 1,
      };

      if (providerId === 'openai') {
        if (targetModel === 'gpt-image-1') {
          bodyPayload.size =
            validAspect === '16:9' ? '1536x1024' : validAspect === '9:16' ? '1024x1536' : '1024x1024';
        } else {
          bodyPayload.size = sizeMap[validAspect] || '1024x1024';
          bodyPayload.response_format = 'b64_json';
        }
      } else {
        bodyPayload.response_format = 'b64_json';
      }

      const upstream = await fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(bodyPayload),
      });

      const data = await upstream.json().catch(() => null);
      if (!upstream.ok) {
        const errMsg = data?.error?.message || `${def.name} Bildfehler (HTTP ${upstream.status})`;
        throw new Error(errMsg);
      }

      const items = Array.isArray(data?.data) ? data.data : [];
      for (const item of items) {
        if (typeof item?.b64_json === 'string' && item.b64_json.length > 0) {
          generatedImages.push({
            dataUrl: `data:image/png;base64,${item.b64_json}`,
            mimeType: 'image/png',
            prompt: effectivePrompt,
            revisedPrompt: typeof item.revised_prompt === 'string' ? item.revised_prompt : undefined,
          });
        }
      }

      if (generatedImages.length === 0) {
        throw new Error('Kein Base64-Bild vom Bildanbieter erhalten.');
      }
    }

    const latencyMs = Date.now() - startedAt;
    cfg.connectionStatus = 'verified';
    cfg.lastLatencyMs = latencyMs;
    cfg.lastError = null;

    appendAuditLog(session, {
      action: 'image_generated',
      providerId,
      model: targetModel,
      status: 'ok',
      latencyMs,
      dlpFlags: dlpLabels,
      summary: `Bild über Server-Relay generiert & übertragen (${def.name} / ${targetModel}).`,
      relayRoute: `Browser → Relais-Server → ${def.endpointHost} (Base64-Tunnel)`,
    });

    res.json({
      text: captionText.trim() || `Bild erfolgreich über ${def.name} (${targetModel}) generiert und direkt über das Server-Relay übertragen.`,
      images: generatedImages,
      providerId,
      providerName: def.name,
      model: targetModel,
      latencyMs,
      dlpRedacted,
      dlpFindings: findings,
      effectivePrompt,
      providers: serializeProviders(session),
      auditLogs: session.auditLogs,
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = extractErrorMessage(err);
    cfg.lastError = message;

    appendAuditLog(session, {
      action: 'image_generated',
      providerId,
      model: targetModel,
      status: 'error',
      latencyMs,
      dlpFlags: dlpLabels,
      summary: `Bildgenerierung über ${def.name} fehlgeschlagen: ${message.slice(0, 140)}`,
      relayRoute: `Browser → Relais-Server → ${def.endpointHost}`,
    });

    res.status(502).json({
      error: message,
      providers: serializeProviders(session),
      auditLogs: session.auditLogs,
    });
  }
});

// 10. High-Accuracy Studio Speech Recognition Relay (Gemini 3.5 Transcribe / OpenAI Whisper / Groq Whisper)
app.post('/api/relay/transcribe', requireSession, async (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const { audioDataUrl, preferredProvider, language } = req.body ?? {};

  if (!session.policy.allowVoiceInput) {
    res.status(403).json({ error: 'Spracherkennung ist in der MDM-Richtlinie deaktiviert.' });
    return;
  }

  if (typeof audioDataUrl !== 'string' || !audioDataUrl.startsWith('data:audio/')) {
    res.status(400).json({ error: 'Ungültige Audiodaten empfangen.' });
    return;
  }

  const parsed = parseDataUrl(audioDataUrl);
  if (!parsed) {
    res.status(400).json({ error: 'Audio-Base64 konnte nicht verarbeitet werden.' });
    return;
  }

  // Pick best available audio-capable provider (respecting preference -> Gemini -> OpenAI -> Groq)
  const candidates: ProviderId[] = [];
  if (isValidProviderId(preferredProvider)) {
    candidates.push(preferredProvider);
  }
  for (const fallback of ['gemini', 'openai', 'groq'] as ProviderId[]) {
    if (!candidates.includes(fallback)) candidates.push(fallback);
  }

  let selectedProvider: ProviderId | null = null;
  let apiKey: string | null = null;

  for (const candidate of candidates) {
    if (!session.policy.allowedProviders.includes(candidate)) continue;
    if (!session.providers[candidate].enabled) continue;
    const key = resolveProviderApiKey(session, candidate);
    if (key) {
      selectedProvider = candidate;
      apiKey = key;
      break;
    }
  }

  if (!selectedProvider || !apiKey) {
    res.status(400).json({
      error:
        'Für die KI-Studio-Spracherkennung muss Gemini, OpenAI (Whisper) oder Groq aktiviert und mit einem API-Schlüssel versehen sein.',
    });
    return;
  }

  const def = PROVIDER_MAP[selectedProvider];
  const langCode = typeof language === 'string' && /^[a-z]{2}(-[A-Z]{2})?$/.test(language) ? language : 'de';
  const startedAt = Date.now();

  try {
    let transcript = '';
    let usedModel = def.defaultAudioModel || 'gemini-3.5-transcribe';

    if (selectedProvider === 'gemini') {
      const ai = createGeminiClient(apiKey);
      usedModel = 'gemini-3.5-transcribe';
      const response = await ai.models.generateContent({
        model: usedModel,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: parsed.mimeType.split(';')[0],
                data: parsed.base64,
              },
            },
            {
              text: `Transkribiere diese Sprachaufnahme präzise mit korrekter Zeichensetzung und Rechtschreibung (Sprache: ${langCode}). Gib ausschließlich das reine Transkript ohne Kommentare zurück.`,
            },
          ],
        },
      });
      transcript = (response.text ?? '').trim();
    } else {
      const buffer = Buffer.from(parsed.base64, 'base64');
      const cleanMime = parsed.mimeType.split(';')[0];
      const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('wav') ? 'wav' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: cleanMime }), `speech.${ext}`);
      usedModel = selectedProvider === 'groq' ? 'whisper-large-v3' : 'whisper-1';
      form.append('model', usedModel);
      form.append('language', langCode.slice(0, 2));

      const url =
        selectedProvider === 'groq'
          ? 'https://api.groq.com/openai/v1/audio/transcriptions'
          : 'https://api.openai.com/v1/audio/transcriptions';

      const upstream = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: form,
      });

      const data = await upstream.json().catch(() => null);
      if (!upstream.ok) {
        const errMsg = data?.error?.message || `Transkriptionsfehler (HTTP ${upstream.status})`;
        throw new Error(errMsg);
      }
      transcript = typeof data?.text === 'string' ? data.text.trim() : '';
    }

    const latencyMs = Date.now() - startedAt;

    appendAuditLog(session, {
      action: 'audio_transcribed',
      providerId: selectedProvider,
      model: usedModel,
      status: 'ok',
      latencyMs,
      dlpFlags: [],
      summary: `Sprachaufnahme via ${def.name} (${usedModel}) transkribiert (${transcript.length} Zeichen).`,
      relayRoute: `Browser → Relais-Server → ${def.endpointHost}`,
    });

    res.json({
      transcript,
      providerId: selectedProvider,
      providerName: def.name,
      model: usedModel,
      latencyMs,
      auditLogs: session.auditLogs,
    });
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = extractErrorMessage(err);

    appendAuditLog(session, {
      action: 'audio_transcribed',
      providerId: selectedProvider,
      status: 'error',
      latencyMs,
      dlpFlags: [],
      summary: `Spracherkennung fehlgeschlagen: ${message.slice(0, 140)}`,
      relayRoute: `Browser → Relais-Server → ${def.endpointHost}`,
    });

    res.status(502).json({
      error: message,
      auditLogs: session.auditLogs,
    });
  }
});

// 11. Optional Server-Side Text-to-Speech (Gemini 3.8 Flash Lite TTS / OpenAI TTS)
app.post('/api/relay/tts', requireSession, async (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const { text, providerId } = req.body ?? {};

  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'Kein Text zum Vorlesen vorhanden.' });
    return;
  }
  const clipped = text.trim().slice(0, 1800);

  const tryOrder: ProviderId[] = [];
  if (isValidProviderId(providerId)) tryOrder.push(providerId);
  if (!tryOrder.includes('gemini')) tryOrder.push('gemini');
  if (!tryOrder.includes('openai')) tryOrder.push('openai');

  let chosen: ProviderId | null = null;
  let apiKey: string | null = null;

  for (const id of tryOrder) {
    if (!session.policy.allowedProviders.includes(id)) continue;
    if (!session.providers[id].enabled) continue;
    const key = resolveProviderApiKey(session, id);
    if (key) {
      chosen = id;
      apiKey = key;
      break;
    }
  }

  if (!chosen || !apiKey) {
    res.status(400).json({ error: 'Kein aktivierter TTS-Anbieter (Gemini oder OpenAI) verfügbar.' });
    return;
  }

  try {
    if (chosen === 'gemini') {
      const ttsAi = createGeminiClient(apiKey, 'v1beta');
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [{ text: clipped }],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });
      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        throw new Error('Keine Audiodaten von Gemini TTS erhalten.');
      }
      res.json({
        audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
        providerId: 'gemini',
      });
    } else {
      const upstream = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'tts-1',
          voice: 'alloy',
          input: clipped,
        }),
      });
      if (!upstream.ok) {
        const errBody = await upstream.text();
        throw new Error(`OpenAI TTS Fehler (HTTP ${upstream.status}): ${errBody.slice(0, 140)}`);
      }
      const arrayBuffer = await upstream.arrayBuffer();
      const base64Audio = Buffer.from(arrayBuffer).toString('base64');
      res.json({
        audioDataUrl: `data:audio/mpeg;base64,${base64Audio}`,
        providerId: 'openai',
      });
    }
  } catch (err) {
    res.status(502).json({ error: extractErrorMessage(err) });
  }
});

// 12. Audit Log Export (CSV or JSON)
app.get('/api/audit/export', requireSession, (req: AuthedRequest, res) => {
  const session = req.gatewaySession!;
  const format = req.query.format === 'csv' ? 'csv' : 'json';

  if (format === 'csv') {
    const header = 'id,timestamp,action,providerId,model,status,latencyMs,dlpFlags,relayRoute,summary';
    const escapeCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = session.auditLogs.map((e) =>
      [
        e.id,
        e.timestamp,
        e.action,
        e.providerId ?? '',
        e.model ?? '',
        e.status,
        e.latencyMs ?? '',
        e.dlpFlags.join('; '),
        e.relayRoute,
        e.summary,
      ]
        .map(escapeCsv)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="relais-audit-log.csv"');
    res.send([header, ...rows].join('\n'));
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="relais-audit-log.json"');
  res.send(JSON.stringify({ sessionId: session.id, policy: session.policy, entries: session.auditLogs }, null, 2));
});

// Mount Vite in dev or static dist in production
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Relais Enterprise AI Gateway läuft auf http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fehler beim Starten des Servers:', err);
  process.exit(1);
});
