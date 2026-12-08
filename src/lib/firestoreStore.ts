import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ALL_PROVIDER_IDS } from '../shared/providers';
import type { ProviderGuideOverrideData } from '../shared/providerGuides';
import type { ChatMessage, ProviderId } from '../shared/types';
import { OperationType, db, handleFirestoreError } from './firebase';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  department: string;
  organizationName: string;
  onboardingCompleted: boolean;
  preferredProviderId: ProviderId;
  preferredModel: string;
  configuredProviders: ProviderId[];
  theme: 'dark' | 'light';
}

export interface SavedChatThread {
  id: string;
  ownerId: string;
  title: string;
  lastProviderId: ProviderId;
  lastModel: string;
  messageCount: number;
  preview: string;
  updatedAtMs: number;
}

export interface AppDashboardConfig {
  greeting: string;
  announcement: string;
  allowServerFallback: boolean;
}

export const DEFAULT_DASHBOARD_CONFIG: AppDashboardConfig = {
  greeting: 'Hallo, wie kann ich dir helfen?',
  announcement: '',
  allowServerFallback: false,
};

function clampString(value: string | null | undefined, max: number, fallback = ''): string {
  const clean = (value ?? '').trim();
  if (!clean) return fallback;
  return clean.slice(0, max);
}

function sanitizeProvidersList(list: unknown): ProviderId[] {
  if (!Array.isArray(list)) return [];
  const valid = list.filter(
    (item): item is ProviderId =>
      typeof item === 'string' && ALL_PROVIDER_IDS.includes(item as ProviderId)
  );
  return Array.from(new Set(valid)).slice(0, 15);
}

function timestampToIso(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  return new Date().toISOString();
}

function timestampToMs(ts: unknown): number {
  if (ts instanceof Timestamp) {
    return ts.toMillis();
  }
  return Date.now();
}

export async function loadOrCreateUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: user.uid,
        displayName: clampString(data.displayName, 80, user.displayName || 'Benutzer'),
        email: clampString(data.email, 160, user.email || 'user@relais.app'),
        photoURL: clampString(data.photoURL, 500, user.photoURL || ''),
        department: clampString(data.department, 80, ''),
        organizationName: clampString(data.organizationName, 80, 'Mein Arbeitsbereich'),
        onboardingCompleted: Boolean(data.onboardingCompleted),
        preferredProviderId: ALL_PROVIDER_IDS.includes(data.preferredProviderId)
          ? (data.preferredProviderId as ProviderId)
          : 'gemini',
        preferredModel: clampString(data.preferredModel, 120, 'gemini-4-hydrogen'),
        configuredProviders: sanitizeProvidersList(data.configuredProviders),
        theme: data.theme === 'light' ? 'light' : 'dark',
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const initial: UserProfile = {
    uid: user.uid,
    displayName: clampString(user.displayName || user.email?.split('@')[0], 80, 'Benutzer'),
    email: clampString(user.email, 160, 'user@relais.app'),
    photoURL: clampString(user.photoURL, 500, ''),
    department: '',
    organizationName: 'Mein Arbeitsbereich',
    onboardingCompleted: false,
    preferredProviderId: 'gemini',
    preferredModel: 'gemini-4-hydrogen',
    configuredProviders: [],
    theme: 'dark',
  };

  try {
    await setDoc(ref, {
      ...initial,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return initial;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  patch: Partial<
    Pick<
      UserProfile,
      | 'displayName'
      | 'photoURL'
      | 'department'
      | 'organizationName'
      | 'onboardingCompleted'
      | 'preferredProviderId'
      | 'preferredModel'
      | 'configuredProviders'
      | 'theme'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.displayName !== undefined) {
    sanitized.displayName = clampString(patch.displayName, 80, 'Benutzer');
  }
  if (patch.photoURL !== undefined) {
    sanitized.photoURL = clampString(patch.photoURL, 500, '');
  }
  if (patch.department !== undefined) {
    sanitized.department = clampString(patch.department, 80, '');
  }
  if (patch.organizationName !== undefined) {
    sanitized.organizationName = clampString(patch.organizationName, 80, '');
  }
  if (patch.onboardingCompleted !== undefined) {
    sanitized.onboardingCompleted = Boolean(patch.onboardingCompleted);
  }
  if (patch.preferredProviderId !== undefined) {
    sanitized.preferredProviderId = ALL_PROVIDER_IDS.includes(patch.preferredProviderId)
      ? patch.preferredProviderId
      : 'gemini';
  }
  if (patch.preferredModel !== undefined) {
    sanitized.preferredModel = clampString(patch.preferredModel, 120, 'gemini-4-hydrogen');
  }
  if (patch.configuredProviders !== undefined) {
    sanitized.configuredProviders = sanitizeProvidersList(patch.configuredProviders);
  }
  if (patch.theme !== undefined) {
    sanitized.theme = patch.theme === 'light' ? 'light' : 'dark';
  }

  try {
    await updateDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserChats(
  uid: string,
  onChats: (chats: SavedChatThread[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = `users/${uid}/chats`;
  const q = query(collection(db, 'users', uid, 'chats'), where('ownerId', '==', uid), limit(40));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedChatThread[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          title: clampString(data.title, 140, 'Neuer Chat'),
          lastProviderId: ALL_PROVIDER_IDS.includes(data.lastProviderId)
            ? (data.lastProviderId as ProviderId)
            : 'gemini',
          lastModel: clampString(data.lastModel, 120, 'gemini-4-hydrogen'),
          messageCount: typeof data.messageCount === 'number' ? data.messageCount : 0,
          preview: clampString(data.preview, 240, ''),
          updatedAtMs: timestampToMs(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onChats(items);
    },
    (error) => {
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }
  );
}

export async function loadChatMessages(uid: string, chatId: string): Promise<ChatMessage[]> {
  const path = `users/${uid}/chats/${chatId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'chats', chatId, 'messages'),
      where('ownerId', '==', uid),
      limit(80)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: data.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        content: String(data.content || ''),
        timestamp: timestampToIso(data.createdAt),
        createdMs: timestampToMs(data.createdAt),
        providerId: ALL_PROVIDER_IDS.includes(data.providerId)
          ? (data.providerId as ProviderId)
          : undefined,
        providerName: data.providerName ? String(data.providerName) : undefined,
        model: data.model ? String(data.model) : undefined,
        mode: data.mode === 'image' ? ('image' as const) : ('text' as const),
        latencyMs: typeof data.latencyMs === 'number' && data.latencyMs > 0 ? data.latencyMs : undefined,
        voiceSource: Boolean(data.voiceSource),
      };
    });

    rows.sort((a, b) => a.createdMs - b.createdMs);
    return rows.map(({ createdMs: _ignored, ...msg }) => msg);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function persistChatTurn(params: {
  uid: string;
  chatId: string | null;
  existingTitle?: string;
  existingCount: number;
  userPrompt: string;
  assistantReply: string;
  providerId: ProviderId;
  providerName: string;
  model: string;
  mode: 'text' | 'image';
  latencyMs: number;
  voiceSource: boolean;
  hasGeneratedImage: boolean;
}): Promise<string> {
  const isNewChat = !params.chatId;
  const chatId = params.chatId || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const chatRef = doc(db, 'users', params.uid, 'chats', chatId);
  const title = isNewChat
    ? clampString(params.userPrompt.replace(/\s+/g, ' '), 72, 'Neuer Chat')
    : clampString(params.existingTitle, 140, 'Chat');
  const preview = clampString(params.assistantReply.replace(/\s+/g, ' '), 180, '');

  const userMsgId = `m_${Date.now()}_u_${Math.random().toString(36).slice(2, 6)}`;
  const assistantMsgId = `m_${Date.now() + 1}_a_${Math.random().toString(36).slice(2, 6)}`;
  const userMsgRef = doc(db, 'users', params.uid, 'chats', chatId, 'messages', userMsgId);
  const assistantMsgRef = doc(db, 'users', params.uid, 'chats', chatId, 'messages', assistantMsgId);

  const batch = writeBatch(db);

  if (isNewChat) {
    batch.set(chatRef, {
      ownerId: params.uid,
      title,
      lastProviderId: params.providerId,
      lastModel: clampString(params.model, 120, 'gemini-4-hydrogen'),
      messageCount: 2,
      preview,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(chatRef, {
      title,
      lastProviderId: params.providerId,
      lastModel: clampString(params.model, 120, 'gemini-4-hydrogen'),
      messageCount: Math.min(10000, params.existingCount + 2),
      preview,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(userMsgRef, {
    ownerId: params.uid,
    chatId,
    role: 'user',
    content: clampString(params.userPrompt, 20000, '(Anfrage)'),
    providerId: params.providerId,
    providerName: clampString(params.providerName, 80, ''),
    model: clampString(params.model, 120, ''),
    mode: params.mode,
    latencyMs: 0,
    voiceSource: Boolean(params.voiceSource),
    hasGeneratedImage: false,
    createdAt: serverTimestamp(),
  });

  batch.set(assistantMsgRef, {
    ownerId: params.uid,
    chatId,
    role: 'assistant',
    content: clampString(params.assistantReply, 20000, '(Antwort)'),
    providerId: params.providerId,
    providerName: clampString(params.providerName, 80, ''),
    model: clampString(params.model, 120, ''),
    mode: params.mode,
    latencyMs: Math.max(0, Math.min(600000, Math.round(params.latencyMs || 0))),
    voiceSource: false,
    hasGeneratedImage: Boolean(params.hasGeneratedImage),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}/chats/${chatId}`);
  }
}

export async function deleteChatThread(uid: string, chatId: string): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const msgSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'chats', chatId, 'messages'),
        where('ownerId', '==', uid),
        limit(100)
      )
    );
    const batch = writeBatch(db);
    msgSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'chats', chatId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Admin-managed Global Dashboard Config & Custom API-Key Guides ---

export function subscribeAppDashboardConfig(
  onData: (config: AppDashboardConfig) => void
): () => void {
  const ref = doc(db, 'appConfig', 'dashboard');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_DASHBOARD_CONFIG);
        return;
      }
      const data = snap.data();
      onData({
        greeting: clampString(data.greeting, 120, DEFAULT_DASHBOARD_CONFIG.greeting),
        announcement: clampString(data.announcement, 600, ''),
        allowServerFallback: Boolean(data.allowServerFallback),
      });
    },
    () => {
      // Fallback cleanly to defaults if rules or doc are not yet set up on manual project
      onData(DEFAULT_DASHBOARD_CONFIG);
    }
  );
}

export async function saveAppDashboardConfig(config: AppDashboardConfig): Promise<void> {
  const path = 'appConfig/dashboard';
  const ref = doc(db, 'appConfig', 'dashboard');
  try {
    await setDoc(ref, {
      greeting: clampString(config.greeting, 120, DEFAULT_DASHBOARD_CONFIG.greeting),
      announcement: clampString(config.announcement, 600, ''),
      allowServerFallback: Boolean(config.allowServerFallback),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeProviderGuides(
  onData: (overrides: Partial<Record<ProviderId, ProviderGuideOverrideData>>) => void
): () => void {
  const q = query(collection(db, 'appConfig', 'dashboard', 'guides'), limit(15));
  return onSnapshot(
    q,
    (snap) => {
      const map: Partial<Record<ProviderId, ProviderGuideOverrideData>> = {};
      for (const d of snap.docs) {
        const data = d.data();
        const pid = data.providerId;
        if (typeof pid === 'string' && ALL_PROVIDER_IDS.includes(pid as ProviderId)) {
          map[pid as ProviderId] = {
            providerId: pid as ProviderId,
            title: clampString(data.title, 120, ''),
            portalUrl: clampString(data.portalUrl, 300, ''),
            stepsText: clampString(data.stepsText, 4000, ''),
          };
        }
      }
      onData(map);
    },
    () => {
      onData({});
    }
  );
}

export async function saveProviderGuideOverride(
  guide: ProviderGuideOverrideData
): Promise<void> {
  const path = `appConfig/dashboard/guides/${guide.providerId}`;
  const ref = doc(db, 'appConfig', 'dashboard', 'guides', guide.providerId);
  try {
    await setDoc(ref, {
      providerId: guide.providerId,
      title: clampString(guide.title, 120, 'API-Schlüssel Anleitung'),
      portalUrl: clampString(guide.portalUrl, 300, ''),
      stepsText: clampString(guide.stepsText, 4000, ''),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProviderGuideOverride(providerId: ProviderId): Promise<void> {
  const path = `appConfig/dashboard/guides/${providerId}`;
  try {
    await deleteDoc(doc(db, 'appConfig', 'dashboard', 'guides', providerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
