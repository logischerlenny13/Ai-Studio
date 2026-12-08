import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  KeyRound,
  Loader2,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import { AccountView } from './components/AccountView';
import { AddModelModal } from './components/AddModelModal';
import { AdminView } from './components/AdminView';
import { AuthGateView } from './components/AuthGateView';
import { MdmPolicyView } from './components/MdmPolicyView';
import { OnboardingKeyView } from './components/OnboardingKeyView';
import { ProvidersView } from './components/ProvidersView';
import { WorkspaceView } from './components/WorkspaceView';
import { clearSessionToken, initGatewaySession, updateMdmPolicy } from './lib/api';
import { ADMIN_EMAIL, auth } from './lib/firebase';
import {
  DEFAULT_DASHBOARD_CONFIG,
  deleteChatThread,
  loadChatMessages,
  loadOrCreateUserProfile,
  persistChatTurn,
  subscribeAppDashboardConfig,
  subscribeProviderGuides,
  subscribeUserChats,
  updateUserProfile,
  type AppDashboardConfig,
  type SavedChatThread,
  type UserProfile,
} from './lib/firestoreStore';
import { DEFAULT_MDM_POLICY } from './shared/providers';
import type { ProviderGuideOverrideData } from './shared/providerGuides';
import type {
  AuditLogEntry,
  ChatMessage,
  MdmPolicy,
  PendingApprovalRequest,
  ProviderId,
  ProviderRuntimeState,
} from './shared/types';

type ActiveTab = 'chats' | 'providers' | 'policies' | 'account' | 'admin';

const TAB_TITLES: Record<ActiveTab, string> = {
  chats: 'Chats',
  providers: 'Anbieter & Keys',
  policies: 'Richtlinien',
  account: 'Mein Konto',
  admin: 'Admin',
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerifiedTick, setEmailVerifiedTick] = useState(0);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [forceOnboarding, setForceOnboarding] = useState(false);
  const [dashboardConfig, setDashboardConfig] = useState<AppDashboardConfig>(
    DEFAULT_DASHBOARD_CONFIG
  );
  const [guideOverrides, setGuideOverrides] = useState<
    Partial<Record<ProviderId, ProviderGuideOverrideData>>
  >({});

  const [tab, setTab] = useState<ActiveTab>('chats');
  const [darkMode, setDarkMode] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState('');

  const [gatewayReady, setGatewayReady] = useState(false);
  const [gatewayError, setGatewayError] = useState<string | null>(null);

  const [providers, setProviders] = useState<ProviderRuntimeState[]>([]);
  const [policy, setPolicy] = useState<MdmPolicy>(DEFAULT_MDM_POLICY);
  const [, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [serverRelayOrigin, setServerRelayOrigin] = useState<string>('');

  const [activeProviderId, setActiveProviderId] = useState<ProviderId>('gemini');
  const [savedChats, setSavedChats] = useState<SavedChatThread[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [pendingQueue, setPendingQueue] = useState<PendingApprovalRequest[]>([]);

  const [addModelOpen, setAddModelOpen] = useState(false);
  const [addModelSuggested, setAddModelSuggested] = useState<ProviderId>('openai');

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // 1. Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setSavedChats([]);
        setActiveChatId(null);
        setMessages([]);
        setPendingQueue([]);
        setForceOnboarding(false);
      }
    });
    return unsubscribe;
  }, []);

  // 2. Initialize server-side relay session (defensively guarded)
  const bootstrapGateway = async () => {
    setGatewayError(null);
    try {
      const state = await initGatewaySession();
      const safeProviders = Array.isArray(state?.providers) ? state.providers : [];
      setProviders(safeProviders);
      if (state?.policy) setPolicy(state.policy);
      setAuditLogs(Array.isArray(state?.auditLogs) ? state.auditLogs : []);
      setServerRelayOrigin(state?.serverRelayOrigin || window.location.origin);

      const firstReady = safeProviders.find(
        (p) => p.enabled && (p.hasUserKey || p.hasServerEnvKey)
      );
      if (firstReady) {
        setActiveProviderId(firstReady.id);
      }
      setGatewayReady(true);
    } catch (err) {
      setGatewayError(
        err instanceof Error ? err.message : 'Verbindung zum Relais-Server fehlgeschlagen.'
      );
      setGatewayReady(true);
    }
  };

  useEffect(() => {
    bootstrapGateway();
  }, []);

  // 3. Derived auth flags (Firestore rules mandate verified email)
  const isEmailVerified = Boolean(firebaseUser?.emailVerified);
  const isAdmin = Boolean(
    firebaseUser && isEmailVerified && firebaseUser.email?.toLowerCase() === ADMIN_EMAIL
  );

  // 4. Load or create user profile in Firestore once signed in & verified
  useEffect(() => {
    if (!authReady || !firebaseUser || !isEmailVerified) return;
    let cancelled = false;
    setProfileLoading(true);

    loadOrCreateUserProfile(firebaseUser)
      .then((loaded) => {
        if (cancelled) return;
        setProfile(loaded);
        setDarkMode(loaded.theme !== 'light');
        if (loaded.preferredProviderId) {
          setActiveProviderId(loaded.preferredProviderId);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Profil konnte nicht geladen werden:', err);
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, isEmailVerified, emailVerifiedTick]);

  // 5. Subscribe to user's saved previous chats from Firestore
  const uid = firebaseUser?.uid;
  useEffect(() => {
    if (!authReady || !uid || !isEmailVerified || !profile) return;
    const unsubscribe = subscribeUserChats(
      uid,
      (chats) => {
        setSavedChats(chats);
      },
      (err) => {
        console.error('Chatliste Fehler:', err);
      }
    );
    return unsubscribe;
  }, [authReady, uid, isEmailVerified, profile]);

  // 6. Subscribe to Admin dashboard config & custom API-key guides
  useEffect(() => {
    if (!authReady || !uid || !isEmailVerified) {
      setDashboardConfig(DEFAULT_DASHBOARD_CONFIG);
      setGuideOverrides({});
      return;
    }
    const unsubConfig = subscribeAppDashboardConfig((cfg) => {
      setDashboardConfig(cfg);
    });
    const unsubGuides = subscribeProviderGuides((guides) => {
      setGuideOverrides(guides);
    });
    return () => {
      unsubConfig();
      unsubGuides();
    };
  }, [authReady, uid, isEmailVerified]);

  // 7. Keep Express backend server-fallback policy synced with Admin config
  useEffect(() => {
    if (!gatewayReady) return;
    updateMdmPolicy({ allowServerFallback: dashboardConfig.allowServerFallback })
      .then((res) => {
        if (res.policy) setPolicy(res.policy);
        if (Array.isArray(res.providers)) setProviders(res.providers);
      })
      .catch(() => {
        // Non-blocking sync
      });
  }, [gatewayReady, dashboardConfig.allowServerFallback]);

  const safeProviders = Array.isArray(providers) ? providers : [];
  const safeAllowed = Array.isArray(policy?.allowedProviders) ? policy.allowedProviders : [];

  const enabledProviders = useMemo(
    () =>
      safeProviders.filter(
        (p) =>
          p.enabled &&
          (p.hasUserKey || (dashboardConfig.allowServerFallback && p.hasServerEnvKey)) &&
          safeAllowed.includes(p.id)
      ),
    [safeProviders, safeAllowed, dashboardConfig.allowServerFallback]
  );

  const filteredChats = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return savedChats;
    return savedChats.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.preview.toLowerCase().includes(q) ||
        c.lastModel.toLowerCase().includes(q)
    );
  }, [savedChats, sidebarSearch]);

  const handleToggleTheme = (nextDark?: boolean) => {
    const resolved = typeof nextDark === 'boolean' ? nextDark : !darkMode;
    setDarkMode(resolved);
    if (firebaseUser && profile) {
      updateUserProfile(firebaseUser.uid, { theme: resolved ? 'dark' : 'light' }).catch(() => {});
      setProfile((prev) => (prev ? { ...prev, theme: resolved ? 'dark' : 'light' } : prev));
    }
  };

  const handleSignOut = async () => {
    clearSessionToken();
    setMessages([]);
    setPendingQueue([]);
    setActiveChatId(null);
    await signOut(auth);
    await bootstrapGateway();
  };

  const handleCompleteOnboarding = async (result: {
    providerId: ProviderId;
    model: string;
    providers: ProviderRuntimeState[];
  }) => {
    const nextProviders = Array.isArray(result.providers) ? result.providers : safeProviders;
    setProviders(nextProviders);
    setActiveProviderId(result.providerId);
    setForceOnboarding(false);

    if (firebaseUser) {
      const configuredIds = nextProviders
        .filter((p) => p.hasUserKey || (dashboardConfig.allowServerFallback && p.hasServerEnvKey))
        .map((p) => p.id);

      await updateUserProfile(firebaseUser.uid, {
        onboardingCompleted: true,
        preferredProviderId: result.providerId,
        preferredModel: result.model,
        configuredProviders: configuredIds,
      });

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              onboardingCompleted: true,
              preferredProviderId: result.providerId,
              preferredModel: result.model,
              configuredProviders: configuredIds,
            }
          : prev
      );
    }
  };

  const handleModelAdded = (result: {
    providerId: ProviderId;
    model: string;
    providers: ProviderRuntimeState[];
  }) => {
    const nextProviders = Array.isArray(result.providers) ? result.providers : safeProviders;
    setProviders(nextProviders);
    setActiveProviderId(result.providerId);

    if (firebaseUser) {
      const configuredIds = nextProviders
        .filter((p) => p.hasUserKey || (dashboardConfig.allowServerFallback && p.hasServerEnvKey))
        .map((p) => p.id);
      updateUserProfile(firebaseUser.uid, {
        preferredProviderId: result.providerId,
        preferredModel: result.model,
        configuredProviders: configuredIds,
      }).catch(() => {});
    }
  };

  const handleSelectSavedChat = async (chat: SavedChatThread) => {
    if (!firebaseUser) return;
    setTab('chats');
    setMobileMenuOpen(false);
    setActiveChatId(chat.id);
    setLoadingMessages(true);
    try {
      const loaded = await loadChatMessages(firebaseUser.uid, chat.id);
      setMessages(loaded);
    } catch (err) {
      console.error('Chat konnte nicht geladen werden:', err);
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleNewChat = () => {
    setActiveChatId(null);
    setMessages([]);
    setTab('chats');
    setMobileMenuOpen(false);
  };

  const handleDeleteSavedChat = async (e: React.MouseEvent, chatId: string) => {
    e.stopPropagation();
    if (!firebaseUser) return;
    try {
      await deleteChatThread(firebaseUser.uid, chatId);
      if (activeChatId === chatId) {
        setActiveChatId(null);
        setMessages([]);
      }
    } catch (err) {
      console.error('Chat konnte nicht gelöscht werden:', err);
    }
  };

  const handlePersistTurn = async (turn: {
    userPrompt: string;
    assistantReply: string;
    providerId: ProviderId;
    providerName: string;
    model: string;
    mode: 'text' | 'image';
    latencyMs: number;
    voiceSource: boolean;
    hasGeneratedImage: boolean;
  }) => {
    if (!firebaseUser) return;
    const currentThread = savedChats.find((c) => c.id === activeChatId);
    try {
      const savedId = await persistChatTurn({
        uid: firebaseUser.uid,
        chatId: activeChatId,
        existingTitle: currentThread?.title,
        existingCount: currentThread?.messageCount ?? messages.length,
        ...turn,
      });
      if (!activeChatId) {
        setActiveChatId(savedId);
      }
    } catch (err) {
      console.error('Chatverlauf konnte nicht gespeichert werden:', err);
    }
  };

  const handleSaveAccountProfile = async (
    patch: Partial<
      Pick<
        UserProfile,
        'displayName' | 'department' | 'organizationName' | 'preferredProviderId' | 'preferredModel' | 'theme'
      >
    >
  ) => {
    if (!firebaseUser) return;
    await updateUserProfile(firebaseUser.uid, patch);
    setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
    if (patch.preferredProviderId) {
      setActiveProviderId(patch.preferredProviderId);
    }
  };

  const handleQuickToggleApproval = async () => {
    try {
      const res = await updateMdmPolicy({ requireApproval: !policy.requireApproval });
      if (res.policy) setPolicy(res.policy);
      if (Array.isArray(res.auditLogs)) setAuditLogs(res.auditLogs);
    } catch {
      // Ignore transient toggle error
    }
  };

  // Loading Screen while Firebase Auth or Profile boots
  if (!authReady || !gatewayReady || (firebaseUser && isEmailVerified && profileLoading && !profile)) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B0E14] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
          <span>Lade Relais…</span>
        </div>
      </div>
    );
  }

  // Step 1: Account Sign-In / Registration Gate (or Email Verification step)
  if (!firebaseUser) {
    return <AuthGateView darkMode={darkMode} onToggleTheme={() => handleToggleTheme()} />;
  }

  if (!isEmailVerified) {
    return (
      <AuthGateView
        darkMode={darkMode}
        onToggleTheme={() => handleToggleTheme()}
        unverifiedUser={firebaseUser}
        onVerifiedRefresh={async () => {
          await firebaseUser.reload();
          await firebaseUser.getIdToken(true);
          setEmailVerifiedTick((t) => t + 1);
        }}
      />
    );
  }

  // Step 2: First API-Key Setup Screen
  if (profile && (!profile.onboardingCompleted || forceOnboarding)) {
    return (
      <OnboardingKeyView
        userName={profile.displayName}
        userEmail={profile.email}
        providers={safeProviders}
        guideOverrides={guideOverrides}
        allowServerFallback={dashboardConfig.allowServerFallback}
        onComplete={handleCompleteOnboarding}
        onSignOut={handleSignOut}
      />
    );
  }

  // Step 3: Main Dashboard
  const activeChatTitle = savedChats.find((c) => c.id === activeChatId)?.title;
  const userInitials = (profile?.displayName || firebaseUser.email || 'U')
    .split(/\s+/)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof MessageSquare;
    count?: number;
  }> = [
    {
      id: 'chats',
      label: 'Chats',
      icon: MessageSquare,
      count: pendingQueue.length > 0 ? pendingQueue.length : undefined,
    },
    {
      id: 'providers',
      label: 'Anbieter & Keys',
      icon: KeyRound,
      count: enabledProviders.length,
    },
    {
      id: 'policies',
      label: 'Richtlinien',
      icon: Shield,
    },
    {
      id: 'account',
      label: 'Mein Konto',
      icon: UserCircle2,
    },
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Admin',
            icon: SlidersHorizontal,
          },
        ]
      : []),
  ];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand + New Chat */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={handleNewChat}
          className="font-display text-lg font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0"
        >
          Relais
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleNewChat}
            title="Neuer Chat"
            className="inline-flex items-center justify-center h-8 w-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label="Menü schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Top-Left Search Field */}
      <div className="px-3 pt-3 pb-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={sidebarSearch}
            onChange={(e) => setSidebarSearch(e.target.value)}
            placeholder="Chats suchen…"
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-[#141923] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Primary Navigation */}
      <nav className="px-3 pb-3 space-y-0.5 shrink-0">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-indigo-600/10 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.05] hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span className="font-mono text-xs tabular-nums opacity-75 shrink-0">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Previous Chats List */}
      <div className="px-3 pt-3 pb-3 border-t border-slate-200 dark:border-white/[0.08] flex-1 overflow-y-auto min-h-0">
        <div className="flex items-center justify-between px-1 mb-2">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Vorherige Chats
          </span>
          <button
            type="button"
            onClick={handleNewChat}
            className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
          >
            Neu
          </button>
        </div>

        {filteredChats.length === 0 ? (
          <div className="px-2 py-3 text-xs text-slate-400 dark:text-slate-500">
            {sidebarSearch.trim()
              ? 'Keine passenden Chats gefunden.'
              : 'Deine Unterhaltungen erscheinen hier automatisch.'}
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredChats.map((chat) => {
              const selected = tab === 'chats' && activeChatId === chat.id;
              return (
                <div
                  key={chat.id}
                  onClick={() => handleSelectSavedChat(chat)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handleSelectSavedChat(chat);
                  }}
                  className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${
                    selected
                      ? 'bg-slate-200/80 dark:bg-white/[0.08] text-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.04] hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">{chat.title}</div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteSavedChat(e, chat.id)}
                    aria-label="Chat löschen"
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-400 hover:text-rose-500 transition-opacity shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer: User Account Quick Bar + Theme Toggle */}
      <div className="p-3 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            setTab('account');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 min-w-0 flex-1 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors text-left"
        >
          {profile?.photoURL ? (
            <img
              src={profile.photoURL}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-indigo-600/15 text-indigo-600 dark:text-indigo-300 text-[11px] font-semibold flex items-center justify-center shrink-0">
              {userInitials}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
              {profile?.displayName || 'Mein Konto'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {profile?.email || firebaseUser.email}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleToggleTheme()}
          title={darkMode ? 'Helles Design' : 'Dunkles Design'}
          className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors shrink-0"
        >
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#F8FAFC] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[272px] shrink-0 border-r border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#10141C]">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-slate-950/60 flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-[280px] max-w-[85vw] h-full bg-white dark:bg-[#10141C] border-r border-slate-200 dark:border-white/[0.08]"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Bar */}
        <header className="h-14 shrink-0 px-5 md:px-8 border-b border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#10141C] flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
              aria-label="Navigation öffnen"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm whitespace-nowrap truncate">
              <span className="text-slate-400 dark:text-slate-500">Relais</span>
              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-950 dark:text-white truncate">
                {tab === 'chats' && activeChatTitle ? activeChatTitle : TAB_TITLES[tab]}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {tab === 'chats' ? (
              <>
                <button
                  type="button"
                  onClick={handleQuickToggleApproval}
                  className="hidden sm:inline-flex items-center h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                >
                  {policy.requireApproval ? 'Freigabe: An' : 'Freigabe: Aus'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddModelSuggested(activeProviderId === 'gemini' ? 'openai' : 'gemini');
                    setAddModelOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Modell hinzufügen</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setTab('chats')}
                className="inline-flex items-center h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                Zu den Chats
              </button>
            )}
          </div>
        </header>

        {gatewayError && (
          <div className="px-5 md:px-8 py-2.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between gap-3 text-xs text-amber-700 dark:text-amber-300">
            <span>Server-Relay Warnung: {gatewayError}</span>
            <button
              type="button"
              onClick={bootstrapGateway}
              className="font-medium underline shrink-0"
            >
              Neu verbinden
            </button>
          </div>
        )}

        <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {tab === 'chats' && (
            <WorkspaceView
              providers={safeProviders}
              policy={policy}
              activeProviderId={activeProviderId}
              onSelectProvider={setActiveProviderId}
              messages={messages}
              loadingMessages={loadingMessages}
              onMessagesChange={setMessages}
              pendingQueue={pendingQueue}
              onPendingQueueChange={setPendingQueue}
              onProvidersUpdate={(next) => setProviders(Array.isArray(next) ? next : [])}
              onAuditUpdate={(next) => setAuditLogs(Array.isArray(next) ? next : [])}
              onOpenAddModel={(suggested) => {
                setAddModelSuggested(suggested || 'openai');
                setAddModelOpen(true);
              }}
              dashboardGreeting={dashboardConfig.greeting}
              dashboardAnnouncement={dashboardConfig.announcement}
              allowServerFallback={dashboardConfig.allowServerFallback}
              onPersistTurn={handlePersistTurn}
            />
          )}

          {tab === 'providers' && (
            <ProvidersView
              providers={safeProviders}
              policy={policy}
              guideOverrides={guideOverrides}
              allowServerFallback={dashboardConfig.allowServerFallback}
              onProvidersUpdate={(next) => setProviders(Array.isArray(next) ? next : [])}
              onAuditUpdate={(next) => setAuditLogs(Array.isArray(next) ? next : [])}
              onSelectActiveAndGo={(id) => {
                setActiveProviderId(id);
                setTab('chats');
              }}
            />
          )}

          {tab === 'policies' && (
            <MdmPolicyView
              policy={policy}
              serverRelayOrigin={serverRelayOrigin}
              onPolicyUpdate={(next) => next && setPolicy(next)}
              onAuditUpdate={(next) => setAuditLogs(Array.isArray(next) ? next : [])}
            />
          )}

          {tab === 'account' && profile && (
            <AccountView
              profile={profile}
              savedChatsCount={savedChats.length}
              activeProvidersCount={enabledProviders.length}
              darkMode={darkMode}
              onSaveProfile={handleSaveAccountProfile}
              onToggleTheme={(nextDark) => handleToggleTheme(nextDark)}
              onRestartOnboarding={() => setForceOnboarding(true)}
              onSignOut={handleSignOut}
            />
          )}

          {tab === 'admin' && isAdmin && (
            <AdminView
              dashboardConfig={dashboardConfig}
              guideOverrides={guideOverrides}
            />
          )}
        </main>
      </div>

      {/* Add Next Model & API Key Modal */}
      <AddModelModal
        open={addModelOpen}
        providers={safeProviders}
        guideOverrides={guideOverrides}
        allowServerFallback={dashboardConfig.allowServerFallback}
        initialProviderId={addModelSuggested}
        onClose={() => setAddModelOpen(false)}
        onAdded={handleModelAdded}
      />
    </div>
  );
}
