import React, { useState } from 'react';
import { Check, KeyRound, Loader2, LogOut, Moon, Sun } from 'lucide-react';
import type { UserProfile } from '../lib/firestoreStore';
import { PROVIDER_CATALOG, PROVIDER_MAP } from '../shared/providers';
import type { ProviderId } from '../shared/types';

interface AccountViewProps {
  profile: UserProfile;
  savedChatsCount: number;
  activeProvidersCount: number;
  darkMode: boolean;
  onSaveProfile: (
    patch: Partial<
      Pick<
        UserProfile,
        'displayName' | 'department' | 'organizationName' | 'preferredProviderId' | 'preferredModel' | 'theme'
      >
    >
  ) => Promise<void>;
  onToggleTheme: (nextDark: boolean) => void;
  onRestartOnboarding: () => void;
  onSignOut: () => void;
}

export function AccountView({
  profile,
  savedChatsCount,
  activeProvidersCount,
  darkMode,
  onSaveProfile,
  onToggleTheme,
  onRestartOnboarding,
  onSignOut,
}: AccountViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [department, setDepartment] = useState(profile.department);
  const [organizationName, setOrganizationName] = useState(profile.organizationName);
  const [preferredProviderId, setPreferredProviderId] = useState<ProviderId>(
    profile.preferredProviderId
  );
  const [preferredModel, setPreferredModel] = useState(profile.preferredModel);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedDef = PROVIDER_MAP[preferredProviderId] || PROVIDER_MAP.gemini;

  const handleProviderChange = (id: ProviderId) => {
    setPreferredProviderId(id);
    setPreferredModel(PROVIDER_MAP[id].defaultTextModel);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Der Anzeigename darf nicht leer sein.');
      return;
    }
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      await onSaveProfile({
        displayName: displayName.trim(),
        department: department.trim(),
        organizationName: organizationName.trim(),
        preferredProviderId,
        preferredModel,
        theme: darkMode ? 'dark' : 'light',
      });
      setSavedNotice('Deine Kontodaten wurden erfolgreich gespeichert.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Änderungen konnten nicht gespeichert werden.');
    } finally {
      setSaving(false);
    }
  };

  const initials = (displayName || profile.email || 'U')
    .split(/\s+/)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
      <div className="max-w-3xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-white/[0.08]">
          <div className="flex items-center gap-4">
            {profile.photoURL ? (
              <img
                src={profile.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover border border-slate-200 dark:border-white/10"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-indigo-600/15 text-indigo-600 dark:text-indigo-300 font-display font-semibold text-lg flex items-center justify-center border border-indigo-500/20">
                {initials}
              </div>
            )}
            <div className="space-y-0.5 min-w-0">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-white truncate">
                Mein Konto
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">{profile.email}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{savedChatsCount} gespeicherte Chats</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{activeProvidersCount} aktive Dienste</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/30 hover:bg-rose-500/[0.06] transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Abmelden</span>
          </button>
        </div>

        {savedNotice && (
          <div className="px-4 py-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {error && (
          <div className="px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/[0.07] text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Profile Edit Form */}
        <form
          onSubmit={handleSubmit}
          className="p-6 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-5"
        >
          <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
            Profildaten &amp; Standard-Einstellungen
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Anzeigename
              </label>
              <input
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Google E-Mail-Adresse (verifiziert)
              </label>
              <input
                type="email"
                value={profile.email}
                disabled
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/[0.03] text-sm text-slate-500 dark:text-slate-400 cursor-not-allowed"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Organisation / Unternehmen
              </label>
              <input
                type="text"
                maxLength={80}
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                placeholder="z. B. Muster GmbH"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Abteilung / Team
              </label>
              <input
                type="text"
                maxLength={80}
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="z. B. IT-Sicherheit, Entwicklung"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Standard-Anbieter
              </label>
              <select
                value={preferredProviderId}
                onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                {PROVIDER_CATALOG.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Standard-Modell
              </label>
              <select
                value={preferredModel}
                onChange={(e) => setPreferredModel(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                {selectedDef.textModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Design-Modus
              </span>
              <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => onToggleTheme(false)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    !darkMode
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Hell</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleTheme(true)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    darkMode
                      ? 'bg-[#1A202E] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dunkel</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>Änderungen speichern</span>
            </button>
          </div>
        </form>

        {/* Quick Setup Actions */}
        <section className="p-6 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-white">
              API-Schlüssel-Assistent
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Öffnet den geführten Einrichtungsbildschirm für deine KI-Plattformen erneut.
            </p>
          </div>
          <button
            type="button"
            onClick={onRestartOnboarding}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Einrichtung öffnen</span>
          </button>
        </section>
      </div>
    </div>
  );
}
