import { useMemo, useState } from 'react';
import { Check, Copy, Download, Loader2, ShieldCheck } from 'lucide-react';
import { updateMdmPolicy } from '../lib/api';
import { redactDlpText, scanDlpText } from '../shared/dlp';
import { PROVIDER_CATALOG } from '../shared/providers';
import type { AuditLogEntry, DlpMode, MdmPolicy, ProviderId } from '../shared/types';
import { ProviderGlyph } from './ProviderGlyph';

interface MdmPolicyViewProps {
  policy: MdmPolicy;
  serverRelayOrigin: string;
  onPolicyUpdate: (policy: MdmPolicy) => void;
  onAuditUpdate: (logs: AuditLogEntry[]) => void;
}

const BLOCKED_CONSUMER_PORTALS = [
  'chatgpt.com',
  'chat.openai.com',
  'gemini.google.com',
  'claude.ai',
  'chat.mistral.ai',
  'perplexity.ai',
  'grok.com',
  'chat.deepseek.com',
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildAppleMobileConfig(policy: MdmPolicy, origin: string): string {
  const safeOrg = escapeXml(policy.organizationName);
  const safeGroup = escapeXml(policy.deviceGroup);
  const safeOrigin = escapeXml(origin);
  const blockedUrlsXml = BLOCKED_CONSUMER_PORTALS.map(
    (domain) => `          <string>https://${domain}</string>`
  ).join('\n');

  const allowedProvidersXml = policy.allowedProviders
    .map((id) => `          <string>${escapeXml(id)}</string>`)
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadDisplayName</key>
  <string>Relais KI-Gateway (${safeOrg})</string>
  <key>PayloadDescription</key>
  <string>Erzwingt KI-Zugriff über das interne Relais Server-Relay und blockiert direkte Consumer-KI-Portale (${safeGroup}).</string>
  <key>PayloadIdentifier</key>
  <string>de.relais.mdm.enterprise-gateway</string>
  <key>PayloadOrganization</key>
  <string>${safeOrg}</string>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>A1B2C3D4-5E6F-47A8-9B0C-1D2E3F4A5B6C</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadIdentifier</key>
      <string>de.relais.mdm.webclip</string>
      <key>PayloadUUID</key>
      <string>B2C3D4E5-6F70-48B9-AC1D-2E3F4A5B6C7D</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Label</key>
      <string>Relais KI-Gateway</string>
      <key>URL</key>
      <string>${safeOrigin}</string>
      <key>FullScreen</key>
      <true/>
      <key>IsRemovable</key>
      <false/>
    </dict>
    <dict>
      <key>PayloadType</key>
      <string>com.apple.applicationaccess</string>
      <key>PayloadIdentifier</key>
      <string>de.relais.mdm.ai-policy</string>
      <key>PayloadUUID</key>
      <string>C3D4E5F6-7081-49CA-BD2E-3F4A5B6C7D8E</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>RelaisGatewayOrigin</key>
      <string>${safeOrigin}</string>
      <key>RequireApprovalGate</key>
      <${policy.requireApproval ? 'true' : 'false'}/>
      <key>EnforceServerRelayOnly</key>
      <${policy.enforceServerRelayOnly ? 'true' : 'false'}/>
      <key>DlpMode</key>
      <string>${escapeXml(policy.dlpMode)}</string>
      <key>AllowedProviders</key>
      <array>
${allowedProvidersXml}
      </array>
      <key>BlockedConsumerPortals</key>
      <array>
${policy.blockDirectPortalAccess ? blockedUrlsXml : ''}
      </array>
    </dict>
  </array>
</dict>
</plist>`;
}

function buildIntuneJson(policy: MdmPolicy, origin: string): string {
  return JSON.stringify(
    {
      '@odata.type': '#microsoft.graph.managedDeviceMobileAppConfiguration',
      displayName: `Relais KI-Gateway — ${policy.organizationName}`,
      description: `MDM-Richtlinie für ${policy.deviceGroup}: Routet KI-Anfragen ausschließlich über das Relais Server-Relay.`,
      settings: {
        gatewayOrigin: origin,
        requireApprovalGate: policy.requireApproval,
        enforceServerRelayOnly: policy.enforceServerRelayOnly,
        zeroRetentionHeaders: policy.zeroRetentionHeaders,
        dlpMode: policy.dlpMode,
        allowImageGeneration: policy.allowImageGeneration,
        allowVoiceInput: policy.allowVoiceInput,
        allowedProviders: policy.allowedProviders,
        edgeBrowserPolicies: {
          URLAllowlist: [origin],
          URLBlocklist: policy.blockDirectPortalAccess ? BLOCKED_CONSUMER_PORTALS : [],
        },
      },
    },
    null,
    2
  );
}

function buildBrowserPolicyJson(policy: MdmPolicy, origin: string): string {
  return JSON.stringify(
    {
      ManagedBookmarks: [
        {
          toplevel_name: policy.organizationName,
        },
        {
          name: 'Relais KI-Gateway (Freigegeben)',
          url: origin,
        },
      ],
      URLAllowlist: [origin],
      URLBlocklist: policy.blockDirectPortalAccess ? BLOCKED_CONSUMER_PORTALS : [],
      RelaisGatewayMetadata: {
        deviceGroup: policy.deviceGroup,
        serverRelayOnly: policy.enforceServerRelayOnly,
        requireManualApproval: policy.requireApproval,
        dlpMode: policy.dlpMode,
        allowedProviders: policy.allowedProviders,
      },
    },
    null,
    2
  );
}

export function MdmPolicyView({
  policy,
  serverRelayOrigin,
  onPolicyUpdate,
  onAuditUpdate,
}: MdmPolicyViewProps) {
  const [orgName, setOrgName] = useState(policy.organizationName);
  const [deviceGroup, setDeviceGroup] = useState(policy.deviceGroup);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [exportTab, setExportTab] = useState<'apple' | 'intune' | 'browser'>('apple');
  const [copiedExport, setCopiedExport] = useState(false);
  const [dlpTestInput, setDlpTestInput] = useState(
    'Bitte sende die Vertragsdaten an sarah.klein@firma.de (IBAN DE89 3704 0044 0532 0130 00, Tel. +49 30 12345678).'
  );

  const applyPolicyPatch = async (patch: Partial<MdmPolicy>, label?: string) => {
    setSaving(true);
    setSavedNotice(null);
    try {
      const res = await updateMdmPolicy(patch);
      onPolicyUpdate(res.policy);
      onAuditUpdate(res.auditLogs);
      if (label) setSavedNotice(label);
    } finally {
      setSaving(false);
    }
  };

  const toggleAllowedProvider = (id: ProviderId) => {
    const exists = policy.allowedProviders.includes(id);
    const next = exists
      ? policy.allowedProviders.filter((item) => item !== id)
      : [...policy.allowedProviders, id];
    applyPolicyPatch({ allowedProviders: next });
  };

  const exportContent = useMemo(() => {
    if (exportTab === 'apple') return buildAppleMobileConfig(policy, serverRelayOrigin);
    if (exportTab === 'intune') return buildIntuneJson(policy, serverRelayOrigin);
    return buildBrowserPolicyJson(policy, serverRelayOrigin);
  }, [exportTab, policy, serverRelayOrigin]);

  const exportMeta = useMemo(() => {
    if (exportTab === 'apple') {
      return { filename: 'relais-mdm-profile.mobileconfig', mime: 'application/x-apple-aspen-config' };
    }
    if (exportTab === 'intune') {
      return { filename: 'relais-intune-policy.json', mime: 'application/json' };
    }
    return { filename: 'relais-chrome-edge-policy.json', mime: 'application/json' };
  }, [exportTab]);

  const handleDownloadExport = () => {
    const blob = new Blob([exportContent], { type: exportMeta.mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportMeta.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyExport = async () => {
    try {
      await navigator.clipboard.writeText(exportContent);
      setCopiedExport(true);
      setTimeout(() => setCopiedExport(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const dlpPreviewFindings = useMemo(() => scanDlpText(dlpTestInput), [dlpTestInput]);
  const dlpPreviewRedacted = useMemo(() => redactDlpText(dlpTestInput).text, [dlpTestInput]);

  return (
    <div className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-white/[0.08]">
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
              MDM &amp; Unternehmens-Richtlinien
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Steuere zentral, welche KI-Dienste über das Server-Relay genutzt werden dürfen,
              erzwinge manuelle Freigaben und erzeuge fertige MDM-Konfigurationsprofile für Jamf,
              Kandji, Microsoft Intune oder Chrome/Edge Enterprise — so bleibt direkter
              ChatGPT-Portalzugriff gesperrt, während Mitarbeiter sicher über Relais arbeiten.
            </p>
          </div>
          {saving && (
            <span className="inline-flex items-center gap-1.5 text-xs text-indigo-500 whitespace-nowrap shrink-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Synchronisiere…</span>
            </span>
          )}
        </div>

        {savedNotice && (
          <div className="px-4 py-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {/* Section 1: Organization & Enforcement Switches */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 p-5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
              Mandant &amp; Gerätegruppe
            </h2>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Unternehmen / Organisation
                </label>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  MDM-Gerätegruppe / Ziel-OU
                </label>
                <input
                  type="text"
                  value={deviceGroup}
                  onChange={(e) => setDeviceGroup(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Relais-Gateway Endpunkt (für MDM-Allowlist)
                </label>
                <div className="h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/[0.03] flex items-center text-xs font-mono text-slate-600 dark:text-slate-300 truncate">
                  {serverRelayOrigin}
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  applyPolicyPatch(
                    { organizationName: orgName, deviceGroup },
                    'Mandanten- und Gruppendaten wurden in der aktiven MDM-Richtlinie gespeichert.'
                  )
                }
                className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors"
              >
                Metadaten übernehmen
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 p-5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
              Durchgesetzte Sicherheits- &amp; Routing-Regeln
            </h2>
            <div className="divide-y divide-slate-200/80 dark:divide-white/[0.06]">
              {(
                [
                  {
                    key: 'requireApproval',
                    title: 'Manuelle Anfrage-Freigabe erzwingen',
                    desc: 'Jede Text- oder Bildanfrage landet zuerst in der Freigabe-Warteschlange und wird erst nach „Akzeptieren“ versendet.',
                    value: policy.requireApproval,
                  },
                  {
                    key: 'enforceServerRelayOnly',
                    title: 'Ausschließlich Server-Relay (Hintergrund-Tunnel)',
                    desc: 'Der Browser baut keine direkten Verbindungen zu OpenAI, Google oder Anthropic auf. Bilder und Texte laufen über den Relais-Server.',
                    value: policy.enforceServerRelayOnly,
                  },
                  {
                    key: 'blockDirectPortalAccess',
                    title: 'Direkte Consumer-KI-Portale im MDM blockieren',
                    desc: 'Nimmt chatgpt.com, chat.openai.com, gemini.google.com und claude.ai in die exportierte MDM-URLBlocklist auf.',
                    value: policy.blockDirectPortalAccess,
                  },
                  {
                    key: 'zeroRetentionHeaders',
                    title: 'Zero-Data-Retention-Header übermitteln',
                    desc: 'Markiert ausgehende Firmenanfragen für kompatible Proxy- und Enterprise-API-Endpunkte.',
                    value: policy.zeroRetentionHeaders,
                  },
                  {
                    key: 'allowImageGeneration',
                    title: 'Bildgenerierung & Base64-Übertragung erlauben',
                    desc: 'Erlaubt Mitarbeitern das Generieren und Herunterladen von KI-Bildern über das Server-Relay.',
                    value: policy.allowImageGeneration,
                  },
                  {
                    key: 'allowVoiceInput',
                    title: 'KI-Spracherkennung & Diktat erlauben',
                    desc: 'Aktiviert Mikrofon-Transkription (Gemini 3.5 Transcribe / Whisper / Browser-Diktat).',
                    value: policy.allowVoiceInput,
                  },
                ] as const
              ).map((rule) => (
                <div key={rule.key} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {rule.title}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{rule.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.value}
                    onClick={() => applyPolicyPatch({ [rule.key]: !rule.value })}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      rule.value ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        rule.value ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Section 2: DLP Filter & Live Test */}
        <section className="p-5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
                DLP-Datenschutzfilter (Data Loss Prevention)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Prüft ausgehende Prompts serverseitig auf IBANs, E-Mail-Adressen, Kreditkarten,
                Telefonnummern und API-Schlüssel.
              </p>
            </div>
            <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.06]">
              {(
                [
                  ['off', 'Aus'],
                  ['warn', 'Warnen'],
                  ['redact', 'Schwärzen'],
                  ['block', 'Blockieren'],
                ] as Array<[DlpMode, string]>
              ).map(([modeVal, label]) => (
                <button
                  key={modeVal}
                  type="button"
                  onClick={() => applyPolicyPatch({ dlpMode: modeVal })}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    policy.dlpMode === modeVal
                      ? 'bg-white dark:bg-[#1A202E] text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200/80 dark:border-white/[0.06]">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                DLP-Testeingabe (Live-Prüfung)
              </label>
              <textarea
                rows={3}
                value={dlpTestInput}
                onChange={(e) => setDlpTestInput(e.target.value)}
                className="w-full resize-none rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] p-3 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Ergebnis bei Modus „{policy.dlpMode}“
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {dlpPreviewFindings.length} Muster erkannt
                </span>
              </div>
              <div className="min-h-[82px] rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/50 dark:bg-[#0D1118] p-3 text-xs font-mono text-slate-700 dark:text-slate-300 leading-relaxed">
                {policy.dlpMode === 'block' && dlpPreviewFindings.length > 0 ? (
                  <span className="text-rose-600 dark:text-rose-400">
                    BLOCKIERT: Versand gestoppt ({dlpPreviewFindings.map((f) => f.label).join(', ')}).
                  </span>
                ) : policy.dlpMode === 'redact' ? (
                  dlpPreviewRedacted
                ) : (
                  dlpTestInput
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Provider Allowlist Matrix */}
        <section className="p-5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
                MDM-Anbieter-Allowlist
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Lege fest, welche KI-Plattformen im Unternehmensnetzwerk über Relais freigegeben
                werden dürfen. Gesperrte Dienste werden serverseitig mit HTTP 403 abgewiesen.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              {policy.allowedProviders.length} / {PROVIDER_CATALOG.length} erlaubt
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {PROVIDER_CATALOG.map((def) => {
              const allowed = policy.allowedProviders.includes(def.id);
              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => toggleAllowedProvider(def.id)}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-left transition-colors ${
                    allowed
                      ? 'border-indigo-500/40 bg-indigo-500/[0.06] text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-white/[0.08] bg-transparent text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ProviderGlyph providerId={def.id} className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{def.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {def.region}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-medium shrink-0">
                    {allowed ? 'Erlaubt' : 'Gesperrt'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 4: MDM Profile Export Generator */}
        <section className="p-5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
                MDM-Profil-Generator &amp; Rollout-Export
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Exportiere deine aktuelle Konfiguration direkt als deploybares Profil für Apple MDM
                (Jamf / Kandji), Microsoft Intune oder Chrome/Edge Enterprise.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyExport}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
              >
                {copiedExport ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedExport ? 'Kopiert' : 'Kopieren'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadExport}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Profil laden</span>
              </button>
            </div>
          </div>

          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.06]">
            {(
              [
                ['apple', 'Apple MDM (.mobileconfig)'],
                ['intune', 'Microsoft Intune (JSON)'],
                ['browser', 'Chrome / Edge Policy (JSON)'],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setExportTab(tabId)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  exportTab === tabId
                    ? 'bg-white dark:bg-[#1A202E] text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <pre className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-950 text-slate-200 text-xs font-mono leading-relaxed overflow-x-auto max-h-80">
            <code>{exportContent}</code>
          </pre>
        </section>
      </div>
    </div>
  );
}
