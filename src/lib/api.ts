import type {
  AuditLogEntry,
  ChatImageAttachment,
  DlpFinding,
  GatewayStateResponse,
  MdmPolicy,
  ProviderId,
  ProviderRuntimeState,
} from '../shared/types';

// Strictly held in JS memory (never written to localStorage or sessionStorage)
let inMemoryBearerToken: string | null = null;

export function clearSessionToken(): void {
  inMemoryBearerToken = null;
}

async function parseJsonSafe(res: Response) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { error: text || `HTTP ${res.status}` };
  }
}

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!inMemoryBearerToken) {
    await initGatewaySession();
  }
  const headers = new Headers(init.headers);
  if (inMemoryBearerToken) {
    headers.set('Authorization', `Bearer ${inMemoryBearerToken}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res = await fetch(path, { ...init, headers });

  // Automatically re-establish an ephemeral session if server restarted
  if (res.status === 401) {
    await initGatewaySession();
    if (inMemoryBearerToken) {
      headers.set('Authorization', `Bearer ${inMemoryBearerToken}`);
    }
    res = await fetch(path, { ...init, headers });
  }
  return res;
}

export async function initGatewaySession(): Promise<GatewayStateResponse> {
  const res = await fetch('/api/session', { method: 'POST' });
  const data = await parseJsonSafe(res);
  if (!res.ok || !data.token || !data.state || !Array.isArray(data.state.providers)) {
    throw new Error(data.error || 'Sitzung konnte nicht initialisiert werden.');
  }
  inMemoryBearerToken = data.token;
  return {
    sessionId: String(data.state.sessionId || ''),
    providers: data.state.providers,
    policy: data.state.policy,
    auditLogs: Array.isArray(data.state.auditLogs) ? data.state.auditLogs : [],
    serverRelayOrigin: String(data.state.serverRelayOrigin || window.location.origin),
  };
}

export async function configureProvider(payload: {
  providerId: ProviderId;
  apiKey?: string;
  enabled?: boolean;
  selectedModel?: string;
  selectedImageModel?: string;
  customBaseUrl?: string;
}): Promise<{ providers: ProviderRuntimeState[] }> {
  const res = await authedFetch('/api/providers/configure', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || !Array.isArray(data.providers)) {
    throw new Error(data.error || 'Anbieter-Konfiguration fehlgeschlagen.');
  }
  return { providers: data.providers };
}

export async function deleteProviderKey(
  providerId: ProviderId
): Promise<{ providers: ProviderRuntimeState[] }> {
  const res = await authedFetch(`/api/providers/${encodeURIComponent(providerId)}/key`, {
    method: 'DELETE',
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || !Array.isArray(data.providers)) {
    throw new Error(data.error || 'API-Schlüssel konnte nicht entfernt werden.');
  }
  return { providers: data.providers };
}

export async function testProviderConnection(providerId: ProviderId): Promise<{
  ok: boolean;
  latencyMs?: number;
  error?: string;
  providers: ProviderRuntimeState[];
  auditLogs: AuditLogEntry[];
}> {
  const res = await authedFetch('/api/providers/test', {
    method: 'POST',
    body: JSON.stringify({ providerId }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok && !data.providers) {
    throw new Error(data.error || 'Verbindungstest fehlgeschlagen.');
  }
  return data;
}

export async function updateMdmPolicy(
  policy: Partial<MdmPolicy>
): Promise<{ policy: MdmPolicy; auditLogs: AuditLogEntry[]; providers?: ProviderRuntimeState[] }> {
  const res = await authedFetch('/api/mdm/policy', {
    method: 'POST',
    body: JSON.stringify(policy),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data.error || 'MDM-Richtlinie konnte nicht gespeichert werden.');
  }
  return data;
}

export async function logRejectedRequest(payload: {
  providerId?: ProviderId;
  mode: 'text' | 'image';
  reason?: string;
}): Promise<{ auditLogs: AuditLogEntry[] }> {
  const res = await authedFetch('/api/audit/reject', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data.error || 'Ablehnung konnte nicht protokolliert werden.');
  }
  return data;
}

export interface ChatRelayResponse {
  text: string;
  images: { dataUrl: string; mimeType: string; prompt: string; revisedPrompt?: string }[];
  providerId: ProviderId;
  providerName: string;
  model: string;
  latencyMs: number;
  dlpRedacted: boolean;
  dlpFindings: DlpFinding[];
  effectivePrompt: string;
  providers: ProviderRuntimeState[];
  auditLogs: AuditLogEntry[];
}

export async function sendChatRelay(payload: {
  providerId: ProviderId;
  model?: string;
  prompt: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  attachments: ChatImageAttachment[];
}): Promise<ChatRelayResponse> {
  const res = await authedFetch('/api/relay/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || 'Anfrage über Server-Relay fehlgeschlagen.') as Error & {
      auditLogs?: AuditLogEntry[];
      providers?: ProviderRuntimeState[];
    };
    err.auditLogs = data.auditLogs;
    err.providers = data.providers;
    throw err;
  }
  return data as ChatRelayResponse;
}

export async function sendImageRelay(payload: {
  providerId: ProviderId;
  model?: string;
  prompt: string;
  aspectRatio: '1:1' | '16:9' | '4:3' | '3:4' | '9:16';
  referenceImage?: string;
}): Promise<ChatRelayResponse> {
  const res = await authedFetch('/api/relay/image', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(data.error || 'Bildgenerierung fehlgeschlagen.') as Error & {
      auditLogs?: AuditLogEntry[];
      providers?: ProviderRuntimeState[];
    };
    err.auditLogs = data.auditLogs;
    err.providers = data.providers;
    throw err;
  }
  return data as ChatRelayResponse;
}

export async function transcribeAudioRelay(payload: {
  audioDataUrl: string;
  preferredProvider?: ProviderId;
  language?: string;
}): Promise<{
  transcript: string;
  providerId: ProviderId;
  providerName: string;
  model: string;
  latencyMs: number;
  auditLogs: AuditLogEntry[];
}> {
  const res = await authedFetch('/api/relay/transcribe', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data.error || 'Spracherkennung fehlgeschlagen.');
  }
  return data;
}

export async function synthesizeSpeechRelay(payload: {
  text: string;
  providerId?: ProviderId;
}): Promise<{ audioDataUrl: string; providerId: ProviderId }> {
  const res = await authedFetch('/api/relay/tts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data.error || 'Sprachausgabe nicht verfügbar.');
  }
  return data;
}

export async function downloadAuditExport(format: 'csv' | 'json'): Promise<void> {
  const res = await authedFetch(`/api/audit/export?format=${format}`, { method: 'GET' });
  if (!res.ok) {
    throw new Error('Prüfprotokoll konnte nicht exportiert werden.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `relais-audit-log.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
