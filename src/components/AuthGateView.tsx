import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

interface AuthGateViewProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  unverifiedUser?: User | null;
  onVerifiedRefresh?: () => Promise<void>;
}

function translateAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-Mail-Adresse oder Passwort ist nicht korrekt.';
    case 'auth/email-already-in-use':
      return 'Für diese E-Mail-Adresse existiert bereits ein Konto. Bitte melde dich an.';
    case 'auth/weak-password':
      return 'Das Passwort muss mindestens 6 Zeichen lang sein.';
    case 'auth/invalid-email':
      return 'Bitte gib eine gültige E-Mail-Adresse ein.';
    case 'auth/too-many-requests':
      return 'Zu viele Versuche. Bitte warte einen Moment und versuche es erneut.';
    case 'auth/operation-not-allowed':
      return 'Diese Anmeldemethode ist in deinem Firebase-Projekt (as-1e226) noch nicht aktiviert. Bitte aktiviere „E-Mail/Passwort“ bzw. „Google“ unter Authentication → Sign-in method.';
    case 'auth/unauthorized-domain':
      return 'Diese Domain muss in deiner Firebase Console (as-1e226 → Authentication → Settings → Authorized domains) eingetragen werden.';
    case 'auth/popup-closed-by-user':
      return 'Anmeldung abgebrochen. Klicke erneut, um fortzufahren.';
    case 'auth/popup-blocked':
      return 'Das Anmeldefenster wurde vom Browser blockiert. Bitte erlaube Popups für diese Seite.';
    default:
      return err instanceof Error
        ? err.message
        : 'Anmeldung fehlgeschlagen. Bitte versuche es erneut.';
  }
}

export function AuthGateView({
  darkMode,
  onToggleTheme,
  unverifiedUser,
  onVerifiedRefresh,
}: AuthGateViewProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Bitte gib E-Mail-Adresse und Passwort ein.');
      return;
    }

    if (authMode === 'register') {
      if (!displayName.trim()) {
        setError('Bitte gib einen Namen für dein Konto ein.');
        return;
      }
      if (password.length < 6) {
        setError('Das Passwort muss mindestens 6 Zeichen lang sein.');
        return;
      }
      if (password !== passwordConfirm) {
        setError('Die beiden Passwörter stimmen nicht überein.');
        return;
      }
    }

    setLoading(true);
    try {
      if (authMode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) });
        await sendEmailVerification(cred.user);
        setInfoNotice(
          'Konto erstellt! Wir haben dir einen Bestätigungs-Link an deine E-Mail-Adresse gesendet.'
        );
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      }
    } catch (err) {
      setError(translateAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setError(null);
    setInfoNotice(null);
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Bitte gib zuerst deine E-Mail-Adresse oben ein, um dein Passwort zurückzusetzen.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setInfoNotice(`Link zum Zurücksetzen des Passworts wurde an ${cleanEmail} gesendet.`);
    } catch (err) {
      setError(translateAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setError(null);
    setInfoNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(translateAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedUser) return;
    setLoading(true);
    setError(null);
    setInfoNotice(null);
    try {
      await sendEmailVerification(unverifiedUser);
      setInfoNotice(`Bestätigungs-E-Mail wurde erneut an ${unverifiedUser.email} gesendet.`);
    } catch (err) {
      setError(translateAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!unverifiedUser || !onVerifiedRefresh) return;
    setLoading(true);
    setError(null);
    try {
      await onVerifiedRefresh();
      if (!auth.currentUser?.emailVerified) {
        setError('Deine E-Mail-Adresse wurde noch nicht bestätigt. Bitte öffne den Link in deinem Postfach (ggf. Spam-Ordner prüfen).');
      }
    } catch (err) {
      setError(translateAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F8FAFC] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100">
      <header className="h-16 px-6 md:px-10 flex items-center justify-between border-b border-slate-200 dark:border-white/[0.08]">
        <span className="font-display text-lg font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0">
          Relais
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
        >
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{darkMode ? 'Hell' : 'Dunkel'}</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-6">
          {/* 3-Step Indicator */}
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-indigo-600 dark:text-indigo-400">1. Konto</span>
            <span aria-hidden="true">/</span>
            <span>2. API-Schlüssel</span>
            <span aria-hidden="true">/</span>
            <span>3. Dashboard</span>
          </div>

          {unverifiedUser ? (
            <div className="p-7 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-5">
              <div className="space-y-2">
                <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400">
                  <Mail className="w-5 h-5" />
                </div>
                <h1 className="font-display text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
                  E-Mail-Adresse bestätigen
                </h1>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Wir haben einen Bestätigungs-Link an{' '}
                  <strong className="font-medium text-slate-900 dark:text-white">
                    {unverifiedUser.email}
                  </strong>{' '}
                  gesendet. Klicke auf den Link in der E-Mail und bestätige danach hier.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              {infoNotice && (
                <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{infoNotice}</span>
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCheckVerified}
                  className="w-full h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>Ich habe bestätigt — Weiter</span>
                </button>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleResendVerification}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Link erneut senden
                  </button>
                  <button
                    type="button"
                    onClick={() => signOut(auth)}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Abmelden</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-7 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] space-y-5">
              {/* Mode Switcher Tabs */}
              <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setError(null);
                    setInfoNotice(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-medium transition-colors ${
                    authMode === 'login'
                      ? 'bg-white dark:bg-[#1A202E] text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Anmelden
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setError(null);
                    setInfoNotice(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-medium transition-colors ${
                    authMode === 'register'
                      ? 'bg-white dark:bg-[#1A202E] text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Konto erstellen
                </button>
              </div>

              <div className="space-y-1">
                <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
                  {authMode === 'login' ? 'Willkommen zurück' : 'Neues Konto erstellen'}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {authMode === 'login'
                    ? 'Melde dich mit E-Mail und Passwort oder deinem Google-Konto an.'
                    : 'Erstelle dein Konto mit E-Mail & Passwort oder direkt über Google.'}
                </p>
              </div>

              {error && (
                <div className="p-3.5 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] text-xs leading-relaxed text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              {infoNotice && (
                <div className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] text-xs leading-relaxed text-emerald-700 dark:text-emerald-300">
                  {infoNotice}
                </div>
              )}

              {/* Email + Password Form */}
              <form onSubmit={handleEmailAuth} className="space-y-3.5">
                {authMode === 'register' && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Dein Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Vor- und Nachname"
                      autoComplete="name"
                      className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    E-Mail-Adresse
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@beispiel.de"
                    autoComplete="email"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label className="font-medium text-slate-700 dark:text-slate-300">
                      Passwort
                    </label>
                    {authMode === 'login' && (
                      <button
                        type="button"
                        onClick={handlePasswordReset}
                        className="text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Passwort vergessen?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={authMode === 'register' ? 'Mindestens 6 Zeichen' : '••••••••'}
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      className="w-full h-10 pl-3 pr-9 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {authMode === 'register' && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Passwort bestätigen
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={passwordConfirm}
                      onChange={(e) => setPasswordConfirm(e.target.value)}
                      placeholder="Passwort wiederholen"
                      autoComplete="new-password"
                      className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D1118] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="w-full h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {authMode === 'login' ? 'Mit E-Mail anmelden' : 'Konto mit E-Mail erstellen'}
                  </span>
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-1 border-t border-slate-200 dark:border-white/10" />
                <span className="px-3 text-xs text-slate-400">oder</span>
                <div className="flex-1 border-t border-slate-200 dark:border-white/10" />
              </div>

              <button
                type="button"
                disabled={loading || googleLoading}
                onClick={handleGoogleSignIn}
                className="w-full h-10 px-4 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-white/[0.04] text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-white/[0.08] disabled:opacity-50 font-medium text-sm flex items-center justify-center gap-3 transition-colors"
              >
                {googleLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0 7.31 0 3.25 2.69 1.29 6.61l4 3.1c.94-2.84 3.59-4.95 6.71-4.95Z"
                    />
                  </svg>
                )}
                <span>Mit Google fortfahren</span>
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
