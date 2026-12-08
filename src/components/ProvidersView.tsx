import { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Loader2,
  PlugZap,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  configureProvider,
  deleteProviderKey,
  testProviderConnection,
} from '../lib/api';
import { PROVIDER_CATALOG } from '../shared/providers';
import {
  resolveProviderGuide,
  type ProviderGuideOverrideData,
} from '../shared/providerGuides';
import type {
  AuditLogEntry,
  MdmPolicy,
  ProviderCapability,
  ProviderId,
  ProviderRuntimeState,
} from '../shared/types';
import { ApiKeyGuideCard } from './ApiKeyGuideCard';
import { ProviderGlyph } from './ProviderGlyph';

interface ProvidersViewProps {
  providers: ProviderRuntimeState[];
  policy: MdmPolicy;
  guideOverrides: Partial<Record<ProviderId, ProviderGuideOverrideData>>;
  allowServerFallback: boolean;
  onProvidersUpdate: (providers: ProviderRuntimeState[]) => void;
  onAuditUpdate: (logs: AuditLogEntry[]) => void;
  onSelectActiveAndGo: (id: ProviderId) => void;
}

const CAPABILITY_LABELS: Record<ProviderCapability, string> = {
  text: 'Text',
  vision: 'Vision',
  image: 'Bildgenerierung',
  audio: 'Spracherkennung',
  tts: 'Sprachausgabe',
};

export function ProvidersView({
  providers,
  policy,
  guideOverrides,
  allowServerFallback,
  onProvidersUpdate,
  onAuditUpdate,
  onSelectActiveAndGo,
}: ProvidersViewProps) {
  const safeProviders = Array.isArray(providers) ? providers : [];
  const safeAllowed = Array.isArray(policy?.allowedProviders) ? policy.allowedProviders : [];

  const [search, setSearch] = useState('');
  const [capFilter, setCapFilter] = useState<'all' | ProviderCapability>('all');
  const [keyDrafts, setKeyDrafts] = useState<Partial<Record<ProviderId, string>>>({});
  const [customUrlDrafts, setCustomUrlDrafts] = useState<Partial<Record<ProviderId, string>>>({});
  const [customModelDrafts, setCustomModelDrafts] = useState<Partial<Record<ProviderId, string>>>({});
  const [revealedKeys, setRevealedKeys] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [expandedGuides, setExpandedGuides] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [savingId, setSavingId] = useState<ProviderId | null>(null);
  const [testingId, setTestingId] = useState<ProviderId | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const providerStateMap = useMemo(() => {
    const map = {} as Record<ProviderId, ProviderRuntimeState>;
    for (const p of safeProviders) {
      map[p.id] = p;
    }
    return map;
  }, [safeProviders]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PROVIDER_CATALOG.filter((def) => {
      if (capFilter !== 'all' && !def.capabilities.includes(capFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        def.name.toLowerCase().includes(q) ||
        def.vendor.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        def.endpointHost.toLowerCase().includes(q)
      );
    });
  }, [search, capFilter]);

  const activeCount = safeProviders.filter(
    (p) =>
      p.enabled &&
      (p.hasUserKey || (allowServerFallback && p.hasServerEnvKey)) &&
      safeAllowed.includes(p.id)
  ).length;

  const handleSaveKey = async (providerId: ProviderId) => {
    const draftKey = (keyDrafts[providerId] ?? '').trim();
    const customUrl = customUrlDrafts[providerId];
    if (!draftKey && customUrl === undefined) return;

    setSavingId(providerId);
    setFeedback(null);
    try {
      const res = await configureProvider({
        providerId,
        ...(draftKey ? { apiKey: draftKey, enabled: true } : {}),
        ...(customUrl !== undefined ? { customBaseUrl: customUrl } : {}),
      });
      onProvidersUpdate(res.providers);
      setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
      setFeedback({
        type: 'ok',
        text: `Konfiguration für ${PROVIDER_CATALOG.find((d) => d.id === providerId)?.name} verschlüsselt im Server-Tresor gespeichert und freigeschaltet.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleEnabled = async (providerId: ProviderId, enabled: boolean) => {
    setSavingId(providerId);
    setFeedback(null);
    try {
      const res = await configureProvider({ providerId, enabled });
      onProvidersUpdate(res.providers);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Status konnte nicht geändert werden.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleModelChange = async (
    providerId: ProviderId,
    field: 'selectedModel' | 'selectedImageModel',
    value: string
  ) => {
    setSavingId(providerId);
    try {
      const res = await configureProvider({
        providerId,
        [field]: value,
      });
      onProvidersUpdate(res.providers);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Modell konnte nicht gespeichert werden.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteKey = async (providerId: ProviderId) => {
    setSavingId(providerId);
    setFeedback(null);
    try {
      const res = await deleteProviderKey(providerId);
      onProvidersUpdate(res.providers);
      setFeedback({
        type: 'ok',
        text: `Benutzer-API-Schlüssel für ${PROVIDER_CATALOG.find((d) => d.id === providerId)?.name} wurde aus dem Server-Speicher entfernt.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Entfernen fehlgeschlagen.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleTest = async (providerId: ProviderId) => {
    setTestingId(providerId);
    setFeedback(null);
    try {
      const res = await testProviderConnection(providerId);
      onProvidersUpdate(res.providers);
      onAuditUpdate(res.auditLogs);
      if (res.ok) {
        setFeedback({
          type: 'ok',
          text: `Server-Relay zu ${PROVIDER_CATALOG.find((d) => d.id === providerId)?.name} erfolgreich getestet (${res.latencyMs} ms).`,
        });
      } else {
        setFeedback({
          type: 'err',
          text: res.error || 'Verbindungstest fehlgeschlagen.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.',
      });
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header & Security Notice */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-white/[0.08]">
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
              Anbieter &amp; API-Key Tresor
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Hinterlege eigene API-Schlüssel für Gemini, ChatGPT (OpenAI), Claude, Mistral,
              OpenRouter, Groq, Grok, DeepSeek, Perplexity oder eigene Firmen-Endpunkte. Schlüssel
              werden AES-256-GCM verschlüsselt im Server-Arbeitsspeicher gehalten und verlassen das
              Backend nie Richtung Browser.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            {activeCount} von {PROVIDER_CATALOG.length} Diensten aktiv
          </div>
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-3 ${
              feedback.type === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/[0.07] text-emerald-700 dark:text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/[0.07] text-rose-700 dark:text-rose-300'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs underline shrink-0"
            >
              Schließen
            </button>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.06] overflow-x-auto">
            {(
              [
                ['all', 'Alle'],
                ['text', 'Text'],
                ['vision', 'Vision'],
                ['image', 'Bildgenerierung'],
                ['audio', 'Spracherkennung'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setCapFilter(val)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  capFilter === val
                    ? 'bg-white dark:bg-[#1A202E] text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Anbieter durchsuchen…"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141923] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Provider List */}
        <div className="space-y-4">
          {filteredCatalog.map((def) => {
            const state = providerStateMap[def.id];
            if (!state) return null;

            const hasAnyKey = state.hasUserKey || (allowServerFallback && state.hasServerEnvKey);
            const mdmAllowed = safeAllowed.includes(def.id);
            const draftKey = keyDrafts[def.id] ?? '';
            const revealed = Boolean(revealedKeys[def.id]);
            const guideExpanded = Boolean(expandedGuides[def.id]);
            const guide = resolveProviderGuide(def.id, guideOverrides);
            const isSaving = savingId === def.id;
            const isTesting = testingId === def.id;

            const statusLabel = !mdmAllowed
              ? 'Durch MDM gesperrt'
              : !hasAnyKey
                ? 'Kein Schlüssel hinterlegt'
                : !state.enabled
                  ? 'Deaktiviert'
                  : state.connectionStatus === 'verified'
                    ? `Verifiziert${state.lastLatencyMs ? ` (${state.lastLatencyMs} ms)` : ''}`
                    : state.connectionStatus === 'error'
                      ? 'Verbindungsfehler'
                      : 'Freigeschaltet';

            const statusColor = !mdmAllowed
              ? 'text-rose-600 dark:text-rose-400'
              : !hasAnyKey || !state.enabled
                ? 'text-slate-500 dark:text-slate-400'
                : state.connectionStatus === 'error'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400';

            return (
              <section
                key={def.id}
                className="p-5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-4"
              >
                {/* Row 1: Identity & Enable Toggle */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <ProviderGlyph providerId={def.id} className="w-4 h-4 text-indigo-500 shrink-0" />
                      <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
                        {def.name}
                      </h2>
                      <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                      <span className={`text-xs font-medium ${statusColor}`}>{statusLabel}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{def.vendor}</span>
                      <span aria-hidden="true">·</span>
                      <span>{def.region}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{def.endpointHost}</span>
                    </div>

                    <p className="text-sm text-slate-600 dark:text-slate-400 pt-0.5">
                      {def.description}
                    </p>

                    <div className="text-xs text-slate-500 dark:text-slate-400 pt-0.5">
                      Funktionen: {def.capabilities.map((c) => CAPABILITY_LABELS[c]).join(' · ')}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {hasAnyKey && state.enabled && mdmAllowed && (
                      <button
                        type="button"
                        onClick={() => onSelectActiveAndGo(def.id)}
                        className="h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                      >
                        Im Chat nutzen
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isSaving || !mdmAllowed}
                      onClick={() => handleToggleEnabled(def.id, !state.enabled)}
                      className={`h-9 px-3.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                        state.enabled && mdmAllowed
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
                          : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      {state.enabled ? 'Freigeschaltet' : 'Freischalten'}
                    </button>
                  </div>
                </div>

                {!mdmAllowed && (
                  <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400 pt-1">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>
                      Dieser Anbieter ist in der aktuellen MDM-Allowlist gesperrt und kann erst nach
                      Freigabe im MDM-Bereich verwendet werden.
                    </span>
                  </div>
                )}

                {/* Row 2: API Key Input & Custom Endpoint */}
                <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.06] grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
                  <div className={def.supportsCustomUrl ? 'lg:col-span-5 space-y-1.5' : 'lg:col-span-6 space-y-1.5'}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label className="font-medium text-slate-700 dark:text-slate-300">
                        API-Schlüssel ({def.keyPrefixHint})
                      </label>
                      {state.hasUserKey ? (
                        <span className="font-mono text-emerald-600 dark:text-emerald-400">
                          Gespeichert: {state.keyPreview}
                        </span>
                      ) : allowServerFallback && state.hasServerEnvKey ? (
                        <span className="font-mono text-indigo-600 dark:text-indigo-400">
                          Server-Schlüssel aktiv
                        </span>
                      ) : null}
                    </div>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type={revealed ? 'text' : 'password'}
                        value={draftKey}
                        onChange={(e) =>
                          setKeyDrafts((prev) => ({ ...prev, [def.id]: e.target.value }))
                        }
                        placeholder={
                          state.hasUserKey
                            ? 'Neuen Schlüssel zum Überschreiben eingeben…'
                            : `${def.keyPrefixHint} hier einfügen…`
                        }
                        autoComplete="off"
                        className="w-full h-9 pl-9 pr-9 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedKeys((prev) => ({ ...prev, [def.id]: !prev[def.id] }))
                        }
                        aria-label={revealed ? 'Schlüssel verbergen' : 'Schlüssel anzeigen'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {revealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {def.supportsCustomUrl && (
                    <div className="lg:col-span-4 space-y-1.5">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        HTTPS Basis-URL (OpenAI-kompatibel)
                      </label>
                      <input
                        type="url"
                        value={customUrlDrafts[def.id] ?? state.customBaseUrl}
                        onChange={(e) =>
                          setCustomUrlDrafts((prev) => ({ ...prev, [def.id]: e.target.value }))
                        }
                        placeholder="https://ai-proxy.firma.de/v1"
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  )}

                  <div
                    className={`${
                      def.supportsCustomUrl ? 'lg:col-span-3' : 'lg:col-span-6'
                    } flex items-center gap-2 flex-wrap lg:justify-end`}
                  >
                    <button
                      type="button"
                      disabled={
                        isSaving ||
                        (!draftKey.trim() &&
                          (!def.supportsCustomUrl || customUrlDrafts[def.id] === undefined))
                      }
                      onClick={() => handleSaveKey(def.id)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                    >
                      {isSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Speichern</span>
                    </button>

                    <button
                      type="button"
                      disabled={isTesting || !hasAnyKey}
                      onClick={() => handleTest(def.id)}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                    >
                      {isTesting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <PlugZap className="w-3.5 h-3.5" />
                      )}
                      <span>Testen</span>
                    </button>

                    {state.hasUserKey && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleDeleteKey(def.id)}
                        title="Gespeicherten API-Schlüssel löschen"
                        className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 hover:text-rose-600 hover:border-rose-500/30 hover:bg-rose-500/10 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 3: Model Selection & Docs Link */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 items-end">
                  <div className="md:col-span-5 space-y-1">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                      Standard-Textmodell
                    </label>
                    <select
                      value={state.selectedModel}
                      onChange={(e) => handleModelChange(def.id, 'selectedModel', e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1118] text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                    >
                      {def.textModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                      {!def.textModels.some((m) => m.id === state.selectedModel) && (
                        <option value={state.selectedModel}>{state.selectedModel} (Eigene ID)</option>
                      )}
                    </select>
                  </div>

                  {def.imageModels.length > 0 ? (
                    <div className="md:col-span-4 space-y-1">
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Bildgenerierungs-Modell
                      </label>
                      <select
                        value={state.selectedImageModel ?? def.defaultImageModel ?? ''}
                        onChange={(e) =>
                          handleModelChange(def.id, 'selectedImageModel', e.target.value)
                        }
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1118] text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                      >
                        {def.imageModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="md:col-span-4 space-y-1">
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Eigene Modell-ID (optional)
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={customModelDrafts[def.id] ?? ''}
                          onChange={(e) =>
                            setCustomModelDrafts((prev) => ({ ...prev, [def.id]: e.target.value }))
                          }
                          placeholder="z.B. anthropic/claude-3.7-sonnet"
                          className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1118] text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          disabled={!(customModelDrafts[def.id] ?? '').trim()}
                          onClick={() => {
                            const val = (customModelDrafts[def.id] ?? '').trim();
                            if (val) {
                              handleModelChange(def.id, 'selectedModel', val);
                              setCustomModelDrafts((prev) => ({ ...prev, [def.id]: '' }));
                            }
                          }}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 whitespace-nowrap shrink-0"
                        >
                          Setzen
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="md:col-span-3 flex md:justify-end items-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGuides((prev) => ({ ...prev, [def.id]: !prev[def.id] }))
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>Anleitung</span>
                      {guideExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      )}
                    </button>

                    {def.docsUrl && (
                      <a
                        href={def.docsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap"
                      >
                        <span>API-Portal</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                {guideExpanded && (
                  <div className="pt-1">
                    <ApiKeyGuideCard guide={guide} compact />
                  </div>
                )}

                {state.lastError && (
                  <div className="text-xs text-rose-600 dark:text-rose-400 pt-1">
                    Letzter Fehler: {state.lastError}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
