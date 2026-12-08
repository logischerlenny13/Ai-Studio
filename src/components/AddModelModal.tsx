import React, { useEffect, useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronUp, Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import { configureProvider } from '../lib/api';
import { PROVIDER_CATALOG, PROVIDER_MAP } from '../shared/providers';
import {
  resolveProviderGuide,
  type ProviderGuideOverrideData,
} from '../shared/providerGuides';
import type { ProviderId, ProviderRuntimeState } from '../shared/types';
import { ApiKeyGuideCard } from './ApiKeyGuideCard';
import { ProviderGlyph } from './ProviderGlyph';

interface AddModelModalProps {
  open: boolean;
  providers: ProviderRuntimeState[];
  guideOverrides: Partial<Record<ProviderId, ProviderGuideOverrideData>>;
  allowServerFallback: boolean;
  initialProviderId?: ProviderId;
  onClose: () => void;
  onAdded: (result: {
    providerId: ProviderId;
    model: string;
    providers: ProviderRuntimeState[];
  }) => void;
}

export function AddModelModal({
  open,
  providers,
  guideOverrides,
  allowServerFallback,
  initialProviderId = 'openai',
  onClose,
  onAdded,
}: AddModelModalProps) {
  const [providerId, setProviderId] = useState<ProviderId>(initialProviderId);
  const [model, setModel] = useState<string>(PROVIDER_MAP[initialProviderId].defaultTextModel);
  const [apiKey, setApiKey] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setProviderId(initialProviderId);
      const st = providers.find((p) => p.id === initialProviderId);
      setModel(st?.selectedModel || PROVIDER_MAP[initialProviderId].defaultTextModel);
      setCustomUrl(st?.customBaseUrl || '');
      setApiKey('');
      setError(null);
      setShowGuide(true);
    }
  }, [open, initialProviderId, providers]);

  if (!open) return null;

  const def = PROVIDER_MAP[providerId];
  const guide = resolveProviderGuide(providerId, guideOverrides);
  const existingState = providers.find((p) => p.id === providerId);
  const alreadyHasKey = Boolean(
    existingState?.hasUserKey || (allowServerFallback && existingState?.hasServerEnvKey)
  );

  const handleSelectProvider = (id: ProviderId) => {
    setProviderId(id);
    const st = providers.find((p) => p.id === id);
    setModel(st?.selectedModel || PROVIDER_MAP[id].defaultTextModel);
    setCustomUrl(st?.customBaseUrl || '');
    setApiKey('');
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedKey = apiKey.trim();
    if (!trimmedKey && !alreadyHasKey) {
      setError(`Bitte gib den API-Schlüssel für ${def.name} ein.`);
      return;
    }

    setSaving(true);
    try {
      const res = await configureProvider({
        providerId,
        ...(trimmedKey ? { apiKey: trimmedKey } : {}),
        enabled: true,
        selectedModel: model,
        ...(def.supportsCustomUrl && customUrl.trim() ? { customBaseUrl: customUrl.trim() } : {}),
      });
      onAdded({
        providerId,
        model,
        providers: res.providers,
      });
      setApiKey('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Modell konnte nicht hinzugefügt werden.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#12161F] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
              Weiteres Modell &amp; API-Key hinzufügen
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Anbieter wählen, Anleitung folgen und den nächsten API-Schlüssel direkt aktivieren.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              KI-Plattform
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PROVIDER_CATALOG.map((item) => {
                const selected = providerId === item.id;
                const st = providers.find((p) => p.id === item.id);
                const configured = Boolean(
                  st && (st.hasUserKey || (allowServerFallback && st.hasServerEnvKey))
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectProvider(item.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors ${
                      selected
                        ? 'border-indigo-500 bg-indigo-500/10 text-slate-950 dark:text-white'
                        : 'border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <ProviderGlyph providerId={item.id} className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span className="text-xs font-medium truncate">{item.name}</span>
                    </span>
                    {configured && <Check className="w-3 h-3 text-emerald-500 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Expandable Step-by-Step Guide */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowGuide((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Wie bekomme ich einen {def.name} API-Schlüssel?</span>
              {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {showGuide && <ApiKeyGuideCard guide={guide} compact />}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Modell auswählen
              </label>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                {def.textModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-slate-700 dark:text-slate-300">
                  API-Schlüssel ({def.keyPrefixHint})
                </label>
                {existingState?.hasUserKey && (
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">
                    {existingState.keyPreview}
                  </span>
                )}
              </div>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    alreadyHasKey
                      ? 'Optional: Neuen Schlüssel eingeben…'
                      : `${def.keyPrefixHint} hier einfügen…`
                  }
                  autoComplete="off"
                  className="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? 'Schlüssel verbergen' : 'Schlüssel anzeigen'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {def.supportsCustomUrl && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                HTTPS Basis-URL
              </label>
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://ki.deine-firma.de/v1"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saving || (!apiKey.trim() && !alreadyHasKey)}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium transition-colors"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>Hinzufügen &amp; aktivieren</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
