import React, { useState } from 'react';
import { ArrowRight, Check, Eye, EyeOff, KeyRound, Loader2, LogOut } from 'lucide-react';
import { configureProvider } from '../lib/api';
import { PROVIDER_CATALOG, PROVIDER_MAP } from '../shared/providers';
import {
  resolveProviderGuide,
  type ProviderGuideOverrideData,
} from '../shared/providerGuides';
import type { ProviderId, ProviderRuntimeState } from '../shared/types';
import { ApiKeyGuideCard } from './ApiKeyGuideCard';
import { ProviderGlyph } from './ProviderGlyph';

interface OnboardingKeyViewProps {
  userName: string;
  userEmail: string;
  providers: ProviderRuntimeState[];
  guideOverrides: Partial<Record<ProviderId, ProviderGuideOverrideData>>;
  allowServerFallback: boolean;
  onComplete: (result: {
    providerId: ProviderId;
    model: string;
    providers: ProviderRuntimeState[];
  }) => Promise<void>;
  onSignOut: () => void;
}

export function OnboardingKeyView({
  userName,
  userEmail,
  providers,
  guideOverrides,
  allowServerFallback,
  onComplete,
  onSignOut,
}: OnboardingKeyViewProps) {
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>('gemini');
  const [selectedModel, setSelectedModel] = useState<string>(PROVIDER_MAP.gemini.defaultTextModel);
  const [apiKey, setApiKey] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const def = PROVIDER_MAP[selectedProvider];
  const guide = resolveProviderGuide(selectedProvider, guideOverrides);
  const currentServerState = providers.find((p) => p.id === selectedProvider);
  const canUseServerKey = allowServerFallback && Boolean(currentServerState?.hasServerEnvKey);

  const handleSelectProvider = (id: ProviderId) => {
    setSelectedProvider(id);
    setSelectedModel(PROVIDER_MAP[id].defaultTextModel);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedKey = apiKey.trim();
    if (!trimmedKey && !canUseServerKey) {
      setError(`Bitte gib deinen eigenen API-Schlüssel für ${def.name} ein.`);
      return;
    }

    setSaving(true);
    try {
      const res = await configureProvider({
        providerId: selectedProvider,
        ...(trimmedKey ? { apiKey: trimmedKey } : {}),
        enabled: true,
        selectedModel,
        ...(def.supportsCustomUrl && customUrl.trim() ? { customBaseUrl: customUrl.trim() } : {}),
      });
      await onComplete({
        providerId: selectedProvider,
        model: selectedModel,
        providers: res.providers,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'API-Schlüssel konnte nicht gespeichert werden.');
    } finally {
      setSaving(false);
    }
  };

  const handleSkipForNow = async () => {
    setSaving(true);
    setError(null);
    try {
      await onComplete({
        providerId: selectedProvider,
        model: selectedModel,
        providers,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Weiterleitung fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F8FAFC] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100">
      <header className="h-16 px-6 md:px-10 flex items-center justify-between border-b border-slate-200 dark:border-white/[0.08]">
        <span className="font-display text-lg font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0">
          Relais
        </span>
        <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span className="hidden sm:inline truncate max-w-[220px]">{userEmail}</span>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Abmelden</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-2xl space-y-6">
          {/* 3-Step Indicator */}
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
              <Check className="w-3.5 h-3.5" />
              <span>1. Konto ({userName})</span>
            </span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
              2. API-Schlüssel
            </span>
            <span aria-hidden="true">/</span>
            <span>3. Dashboard</span>
          </div>

          <div className="p-6 md:p-8 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-6">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
                Deinen ersten API-Schlüssel angeben
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Wähle eine KI-Plattform aus – darunter findest du direkt die Schritt-für-Schritt-Anleitung,
                wie du deinen eigenen API-Schlüssel erstellst.
              </p>
            </div>

            {error && (
              <div className="p-3.5 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            {/* Provider Picker Grid */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                KI-Plattform wählen
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {PROVIDER_CATALOG.map((item) => {
                  const active = selectedProvider === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectProvider(item.id)}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors ${
                        active
                          ? 'border-indigo-500 bg-indigo-500/10 text-slate-950 dark:text-white'
                          : 'border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <ProviderGlyph
                        providerId={item.id}
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-indigo-500' : 'text-slate-400'
                        }`}
                      />
                      <span className="text-xs font-medium truncate">{item.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Step-by-Step Guide for Selected Provider */}
            <ApiKeyGuideCard guide={guide} />

            <form
              onSubmit={handleSubmit}
              className="space-y-4 pt-2 border-t border-slate-200 dark:border-white/[0.08]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Start-Modell
                  </label>
                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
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
                      Dein API-Schlüssel ({def.keyPrefixHint})
                    </label>
                    {canUseServerKey && (
                      <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                        Server-Fallback aktiv
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={`${def.keyPrefixHint} hier einfügen`}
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
                    HTTPS Basis-URL (OpenAI-kompatibel)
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

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSkipForNow}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors text-left"
                >
                  Später unter „Anbieter &amp; Keys“ hinzufügen
                </button>

                <button
                  type="submit"
                  disabled={saving || (!apiKey.trim() && !canUseServerKey)}
                  className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Schlüssel speichern &amp; weiter</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
