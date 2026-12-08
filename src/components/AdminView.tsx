import React, { useEffect, useState } from 'react';
import { Check, Loader2, RotateCcw } from 'lucide-react';
import {
  deleteProviderGuideOverride,
  saveAppDashboardConfig,
  saveProviderGuideOverride,
  type AppDashboardConfig,
} from '../lib/firestoreStore';
import { PROVIDER_CATALOG } from '../shared/providers';
import {
  DEFAULT_PROVIDER_GUIDES,
  resolveProviderGuide,
  type ProviderGuideOverrideData,
} from '../shared/providerGuides';
import type { ProviderId } from '../shared/types';
import { ApiKeyGuideCard } from './ApiKeyGuideCard';
import { ProviderGlyph } from './ProviderGlyph';

interface AdminViewProps {
  dashboardConfig: AppDashboardConfig;
  guideOverrides: Partial<Record<ProviderId, ProviderGuideOverrideData>>;
}

export function AdminView({ dashboardConfig, guideOverrides }: AdminViewProps) {
  const [greeting, setGreeting] = useState(dashboardConfig.greeting);
  const [announcement, setAnnouncement] = useState(dashboardConfig.announcement);
  const [allowServerFallback, setAllowServerFallback] = useState(
    dashboardConfig.allowServerFallback
  );
  const [savingDashboard, setSavingDashboard] = useState(false);
  const [dashboardFeedback, setDashboardFeedback] = useState<string | null>(null);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [selectedGuideProvider, setSelectedGuideProvider] = useState<ProviderId>('gemini');
  const [guideTitle, setGuideTitle] = useState('');
  const [guidePortalUrl, setGuidePortalUrl] = useState('');
  const [guideStepsText, setGuideStepsText] = useState('');
  const [savingGuide, setSavingGuide] = useState(false);
  const [guideFeedback, setGuideFeedback] = useState<string | null>(null);
  const [guideError, setGuideError] = useState<string | null>(null);

  useEffect(() => {
    setGreeting(dashboardConfig.greeting);
    setAnnouncement(dashboardConfig.announcement);
    setAllowServerFallback(dashboardConfig.allowServerFallback);
  }, [dashboardConfig]);

  useEffect(() => {
    const resolved = resolveProviderGuide(selectedGuideProvider, guideOverrides);
    setGuideTitle(resolved.title);
    setGuidePortalUrl(resolved.portalUrl);
    setGuideStepsText(resolved.steps.join('\n'));
    setGuideFeedback(null);
    setGuideError(null);
  }, [selectedGuideProvider, guideOverrides]);

  const handleSaveDashboard = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDashboard(true);
    setDashboardFeedback(null);
    setDashboardError(null);
    try {
      await saveAppDashboardConfig({
        greeting: greeting.trim() || 'Hallo, wie kann ich dir helfen?',
        announcement: announcement.trim(),
        allowServerFallback,
      });
      setDashboardFeedback('Dashboard-Einstellungen gespeichert und sofort für alle Nutzer aktiv.');
    } catch (err) {
      setDashboardError(
        err instanceof Error ? err.message : 'Dashboard-Einstellungen konnten nicht gespeichert werden.'
      );
    } finally {
      setSavingDashboard(false);
    }
  };

  const handleSaveGuide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guideTitle.trim() || !guideStepsText.trim()) {
      setGuideError('Titel und Anleitungsschritte dürfen nicht leer sein.');
      return;
    }
    setSavingGuide(true);
    setGuideFeedback(null);
    setGuideError(null);
    try {
      await saveProviderGuideOverride({
        providerId: selectedGuideProvider,
        title: guideTitle.trim(),
        portalUrl: guidePortalUrl.trim(),
        stepsText: guideStepsText.trim(),
      });
      setGuideFeedback('Eigene API-Key-Anleitung gespeichert.');
    } catch (err) {
      setGuideError(err instanceof Error ? err.message : 'Anleitung konnte nicht gespeichert werden.');
    } finally {
      setSavingGuide(false);
    }
  };

  const handleResetGuide = async () => {
    setSavingGuide(true);
    setGuideFeedback(null);
    setGuideError(null);
    try {
      await deleteProviderGuideOverride(selectedGuideProvider);
      const base = DEFAULT_PROVIDER_GUIDES[selectedGuideProvider];
      setGuideTitle(base.title);
      setGuidePortalUrl(base.portalUrl);
      setGuideStepsText(base.steps.join('\n'));
      setGuideFeedback('Auf Standard-Anleitung zurückgesetzt.');
    } catch (err) {
      setGuideError(err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.');
    } finally {
      setSavingGuide(false);
    }
  };

  const previewGuide = {
    ...DEFAULT_PROVIDER_GUIDES[selectedGuideProvider],
    title: guideTitle.trim() || DEFAULT_PROVIDER_GUIDES[selectedGuideProvider].title,
    portalUrl: guidePortalUrl.trim(),
    steps: guideStepsText
      .split('\n')
      .map((l) => l.replace(/^\d+[.)]\s*/, '').trim())
      .filter(Boolean),
  };

  const hasCustomOverride = Boolean(guideOverrides[selectedGuideProvider]);

  return (
    <div className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="pb-5 border-b border-slate-200 dark:border-white/[0.08] space-y-1.5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Admin-Bereich
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Bearbeite den Dashboard-Text, hinterlege Hinweise für alle Nutzer und passe die
            API-Schlüssel-Anleitungen für jede einzelne KI-Plattform zentral an.
          </p>
        </div>

        {/* Section 1: Dashboard Greeting & Notice */}
        <form
          onSubmit={handleSaveDashboard}
          className="p-6 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-5"
        >
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
              Dashboard-Inhalt &amp; Schlüssel-Modus
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Texte erscheinen direkt im Chat-Dashboard für alle angemeldeten Konten.
            </p>
          </div>

          {dashboardFeedback && (
            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] text-xs text-emerald-700 dark:text-emerald-300">
              {dashboardFeedback}
            </div>
          )}

          {dashboardError && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] text-xs text-rose-700 dark:text-rose-300">
              {dashboardError}
            </div>
          )}

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Haupt-Überschrift auf dem Dashboard
              </label>
              <input
                type="text"
                maxLength={120}
                value={greeting}
                onChange={(e) => setGreeting(e.target.value)}
                placeholder="Hallo, wie kann ich dir helfen?"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Dashboard-Hinweis / Ankündigung (optional, leer lassen zum Ausblenden)
              </label>
              <textarea
                rows={3}
                maxLength={600}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="z. B. Willkommen! Bitte trage zuerst deinen persönlichen API-Key ein."
                className="w-full resize-none rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] p-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Gemeinsamen Server-API-Key als Fallback erlauben
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Wenn deaktiviert, muss jeder Nutzer zwingend seinen eigenen API-Schlüssel
                  eingeben, damit eine KI antwortet.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allowServerFallback}
                onClick={() => setAllowServerFallback((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  allowServerFallback ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    allowServerFallback ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingDashboard}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium transition-colors"
            >
              {savingDashboard ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>Dashboard speichern</span>
            </button>
          </div>
        </form>

        {/* Section 2: Custom API-Key Guides Editor */}
        <section className="p-6 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-5">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
              API-Schlüssel-Anleitungen verwalten
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Wähle einen Anbieter aus, um die Schritt-für-Schritt-Anleitung für deine Nutzer
              individuell anzupassen (eine Zeile pro Schritt).
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {PROVIDER_CATALOG.map((p) => {
              const selected = selectedGuideProvider === p.id;
              const customized = Boolean(guideOverrides[p.id]);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedGuideProvider(p.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors ${
                    selected
                      ? 'border-indigo-500 bg-indigo-500/10 text-slate-950 dark:text-white'
                      : 'border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <ProviderGlyph providerId={p.id} className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="text-xs font-medium truncate">{p.name}</span>
                  </span>
                  {customized && <span className="text-[10px] font-mono text-indigo-500 shrink-0">Eig.</span>}
                </button>
              );
            })}
          </div>

          {guideFeedback && (
            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] text-xs text-emerald-700 dark:text-emerald-300">
              {guideFeedback}
            </div>
          )}

          {guideError && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] text-xs text-rose-700 dark:text-rose-300">
              {guideError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
            <form onSubmit={handleSaveGuide} className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Überschrift der Anleitung
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={guideTitle}
                  onChange={(e) => setGuideTitle(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Direktlink zum API-Portal (optional)
                </label>
                <input
                  type="url"
                  maxLength={300}
                  value={guidePortalUrl}
                  onChange={(e) => setGuidePortalUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Schritte (eine Zeile = ein nummerierter Schritt)
                </label>
                <textarea
                  rows={6}
                  maxLength={4000}
                  value={guideStepsText}
                  onChange={(e) => setGuideStepsText(e.target.value)}
                  className="w-full resize-y rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                {hasCustomOverride ? (
                  <button
                    type="button"
                    disabled={savingGuide}
                    onClick={handleResetGuide}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Standard wiederherstellen</span>
                  </button>
                ) : (
                  <span className="text-xs text-slate-400">Aktuell: Standard-Anleitung</span>
                )}

                <button
                  type="submit"
                  disabled={savingGuide}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium transition-colors"
                >
                  {savingGuide ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Anleitung speichern</span>
                </button>
              </div>
            </form>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Live-Vorschau für Nutzer
              </div>
              <ApiKeyGuideCard guide={previewGuide} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
