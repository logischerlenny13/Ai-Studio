import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Download,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Volume2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  logRejectedRequest,
  sendChatRelay,
  sendImageRelay,
  synthesizeSpeechRelay,
} from '../lib/api';
import { scanDlpText } from '../shared/dlp';
import { PROVIDER_MAP } from '../shared/providers';
import type {
  AuditLogEntry,
  ChatImageAttachment,
  ChatMessage,
  MdmPolicy,
  PendingApprovalRequest,
  ProviderId,
  ProviderRuntimeState,
} from '../shared/types';
import { ProviderGlyph } from './ProviderGlyph';
import { SafeMarkdown } from './SafeMarkdown';
import { VoiceRecorderControl } from './VoiceRecorderControl';

interface WorkspaceViewProps {
  providers: ProviderRuntimeState[];
  policy: MdmPolicy;
  activeProviderId: ProviderId;
  onSelectProvider: (id: ProviderId) => void;
  messages: ChatMessage[];
  loadingMessages: boolean;
  onMessagesChange: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  pendingQueue: PendingApprovalRequest[];
  onPendingQueueChange: React.Dispatch<React.SetStateAction<PendingApprovalRequest[]>>;
  onProvidersUpdate: (providers: ProviderRuntimeState[]) => void;
  onAuditUpdate: (logs: AuditLogEntry[]) => void;
  onOpenAddModel: (suggestedProvider?: ProviderId) => void;
  dashboardGreeting: string;
  dashboardAnnouncement: string;
  allowServerFallback: boolean;
  onPersistTurn: (turn: {
    userPrompt: string;
    assistantReply: string;
    providerId: ProviderId;
    providerName: string;
    model: string;
    mode: 'text' | 'image';
    latencyMs: number;
    voiceSource: boolean;
    hasGeneratedImage: boolean;
  }) => Promise<void>;
}

const ASPECT_RATIOS: Array<'1:1' | '16:9' | '4:3' | '3:4' | '9:16'> = [
  '1:1',
  '16:9',
  '4:3',
  '3:4',
  '9:16',
];

function getReadableModelLabel(providerId: ProviderId, modelId: string): string {
  const def = PROVIDER_MAP[providerId];
  if (!def) return modelId;
  const found =
    def.textModels.find((m) => m.id === modelId) ||
    def.imageModels.find((m) => m.id === modelId);
  if (found) {
    return found.label.replace(/\s*\(.*?\)\s*/g, '').trim();
  }
  return modelId;
}

export function WorkspaceView({
  providers,
  policy,
  activeProviderId,
  onSelectProvider,
  messages,
  loadingMessages,
  onMessagesChange,
  pendingQueue,
  onPendingQueueChange,
  onProvidersUpdate,
  onAuditUpdate,
  onOpenAddModel,
  dashboardGreeting,
  dashboardAnnouncement,
  allowServerFallback,
  onPersistTurn,
}: WorkspaceViewProps) {
  const safeProviders = Array.isArray(providers) ? providers : [];
  const safeAllowed = Array.isArray(policy?.allowedProviders) ? policy.allowedProviders : [];

  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '4:3' | '3:4' | '9:16'>('16:9');
  const [attachments, setAttachments] = useState<ChatImageAttachment[]>([]);
  const [voiceSource, setVoiceSource] = useState(false);
  const [voiceBanner, setVoiceBanner] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ dataUrl: string; prompt: string } | null>(
    null
  );
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(event.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const usableProviders = useMemo(() => {
    return safeProviders.filter((p) => {
      const hasKey = p.hasUserKey || (allowServerFallback && p.hasServerEnvKey);
      const allowed = safeAllowed.includes(p.id);
      if (!p.enabled || !hasKey || !allowed) return false;
      if (mode === 'image') {
        return PROVIDER_MAP[p.id]?.capabilities.includes('image');
      }
      return true;
    });
  }, [safeProviders, safeAllowed, mode, allowServerFallback]);

  const effectiveProviderId = useMemo<ProviderId>(() => {
    if (usableProviders.some((p) => p.id === activeProviderId)) {
      return activeProviderId;
    }
    return usableProviders[0]?.id ?? activeProviderId ?? 'gemini';
  }, [usableProviders, activeProviderId]);

  const effectiveProviderState = safeProviders.find((p) => p.id === effectiveProviderId);
  const effectiveProviderDef = PROVIDER_MAP[effectiveProviderId] || PROVIDER_MAP.gemini;
  const activeModelId =
    mode === 'image'
      ? effectiveProviderState?.selectedImageModel ||
        effectiveProviderDef.defaultImageModel ||
        effectiveProviderDef.defaultTextModel
      : effectiveProviderState?.selectedModel || effectiveProviderDef.defaultTextModel;

  const activeModelName = getReadableModelLabel(effectiveProviderId, activeModelId);

  const hasStudioAudioProvider = useMemo(() => {
    return (['gemini', 'openai', 'groq'] as ProviderId[]).some((id) => {
      const p = safeProviders.find((item) => item.id === id);
      return Boolean(
        p &&
          p.enabled &&
          (p.hasUserKey || (allowServerFallback && p.hasServerEnvKey)) &&
          safeAllowed.includes(id)
      );
    });
  }, [safeProviders, safeAllowed, allowServerFallback]);

  const liveDlpFindings = useMemo(() => scanDlpText(prompt), [prompt]);

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    });
  };

  const handleFilePick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorBanner(null);

    const nextAttachments: ChatImageAttachment[] = [];
    for (const file of Array.from(files).slice(0, 4 - attachments.length)) {
      if (!file.type.startsWith('image/')) {
        setErrorBanner('Es können derzeit nur Bilddateien (PNG, JPG, WebP) angehängt werden.');
        continue;
      }
      if (file.size > 6 * 1024 * 1024) {
        setErrorBanner(`Datei „${file.name}“ überschreitet das Limit von 6 MB.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'));
        reader.readAsDataURL(file);
      });
      nextAttachments.push({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        mimeType: file.type,
        dataUrl,
        name: file.name,
      });
    }

    if (nextAttachments.length > 0) {
      setAttachments((prev) => [...prev, ...nextAttachments].slice(0, 4));
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const executeDispatch = async (request: {
    id: string;
    mode: 'text' | 'image';
    prompt: string;
    targetProviderId: ProviderId;
    targetModel?: string;
    aspectRatio?: '1:1' | '16:9' | '4:3' | '3:4' | '9:16';
    attachments: ChatImageAttachment[];
    voiceSource: boolean;
  }) => {
    setErrorBanner(null);
    setSendingId(request.id);

    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      content: request.prompt,
      timestamp: new Date().toISOString(),
      mode: request.mode,
      attachments: request.attachments,
      voiceSource: request.voiceSource,
    };

    onMessagesChange((prev) => [...prev, userMsg]);
    scrollToBottom();

    try {
      if (request.mode === 'image') {
        const res = await sendImageRelay({
          providerId: request.targetProviderId,
          model: request.targetModel,
          prompt: request.prompt,
          aspectRatio: request.aspectRatio ?? '16:9',
          referenceImage: request.attachments[0]?.dataUrl,
        });

        if (Array.isArray(res.providers)) onProvidersUpdate(res.providers);
        if (Array.isArray(res.auditLogs)) onAuditUpdate(res.auditLogs);

        const assistantMsg: ChatMessage = {
          id: `msg_a_${Date.now()}`,
          role: 'assistant',
          content: res.text,
          timestamp: new Date().toISOString(),
          providerId: res.providerId,
          providerName: res.providerName,
          model: res.model,
          mode: 'image',
          latencyMs: res.latencyMs,
          generatedImages: res.images,
          dlpRedacted: res.dlpRedacted,
          dlpFindings: res.dlpFindings,
        };
        onMessagesChange((prev) => [...prev, assistantMsg]);

        await onPersistTurn({
          userPrompt: request.prompt,
          assistantReply: res.text,
          providerId: res.providerId,
          providerName: res.providerName,
          model: res.model,
          mode: 'image',
          latencyMs: res.latencyMs,
          voiceSource: request.voiceSource,
          hasGeneratedImage: res.images.length > 0,
        });
      } else {
        const recentHistory = messages
          .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.error)
          .slice(-10)
          .map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: m.content,
          }));

        const res = await sendChatRelay({
          providerId: request.targetProviderId,
          model: request.targetModel,
          prompt: request.prompt,
          history: recentHistory,
          attachments: request.attachments,
        });

        if (Array.isArray(res.providers)) onProvidersUpdate(res.providers);
        if (Array.isArray(res.auditLogs)) onAuditUpdate(res.auditLogs);

        const assistantMsg: ChatMessage = {
          id: `msg_a_${Date.now()}`,
          role: 'assistant',
          content: res.text,
          timestamp: new Date().toISOString(),
          providerId: res.providerId,
          providerName: res.providerName,
          model: res.model,
          mode: 'text',
          latencyMs: res.latencyMs,
          generatedImages: res.images.length > 0 ? res.images : undefined,
          dlpRedacted: res.dlpRedacted,
          dlpFindings: res.dlpFindings,
        };
        onMessagesChange((prev) => [...prev, assistantMsg]);

        await onPersistTurn({
          userPrompt: request.prompt,
          assistantReply: res.text,
          providerId: res.providerId,
          providerName: res.providerName,
          model: res.model,
          mode: 'text',
          latencyMs: res.latencyMs,
          voiceSource: request.voiceSource,
          hasGeneratedImage: res.images.length > 0,
        });
      }
      scrollToBottom();
    } catch (err) {
      const typedErr = err as Error & {
        auditLogs?: AuditLogEntry[];
        providers?: ProviderRuntimeState[];
      };
      if (Array.isArray(typedErr.auditLogs)) onAuditUpdate(typedErr.auditLogs);
      if (Array.isArray(typedErr.providers)) onProvidersUpdate(typedErr.providers);

      const errMsg = typedErr.message || 'Anfrage fehlgeschlagen.';
      setErrorBanner(errMsg);
      onMessagesChange((prev) => [
        ...prev,
        {
          id: `msg_e_${Date.now()}`,
          role: 'assistant',
          content: errMsg,
          timestamp: new Date().toISOString(),
          providerId: request.targetProviderId,
          providerName: PROVIDER_MAP[request.targetProviderId].name,
          error: errMsg,
        },
      ]);
      scrollToBottom();
    } finally {
      setSendingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = prompt.trim();
    if (!cleaned || sendingId) return;
    setErrorBanner(null);

    if (mode === 'image' && !policy.allowImageGeneration) {
      setErrorBanner('Bildgenerierung ist in den Richtlinien derzeit deaktiviert.');
      return;
    }

    if (usableProviders.length === 0) {
      onOpenAddModel(mode === 'image' ? 'openai' : 'gemini');
      return;
    }

    const chosenState = safeProviders.find((p) => p.id === effectiveProviderId);
    const chosenDef = PROVIDER_MAP[effectiveProviderId];
    const targetModel =
      mode === 'image'
        ? chosenState?.selectedImageModel || chosenDef.defaultImageModel || ''
        : chosenState?.selectedModel || chosenDef.defaultTextModel;

    const currentAttachments = [...attachments];
    const wasVoice = voiceSource;

    setPrompt('');
    setAttachments([]);
    setVoiceSource(false);
    setVoiceBanner(null);

    if (policy.requireApproval) {
      const pending: PendingApprovalRequest = {
        id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        mode,
        prompt: cleaned,
        targetProviderId: effectiveProviderId,
        targetModel,
        aspectRatio: mode === 'image' ? aspectRatio : undefined,
        attachments: currentAttachments,
        dlpFindings: scanDlpText(cleaned),
        voiceSource: wasVoice,
        status: 'pending',
      };
      onPendingQueueChange((prev) => [pending, ...prev]);
    } else {
      await executeDispatch({
        id: `direct_${Date.now()}`,
        mode,
        prompt: cleaned,
        targetProviderId: effectiveProviderId,
        targetModel,
        aspectRatio: mode === 'image' ? aspectRatio : undefined,
        attachments: currentAttachments,
        voiceSource: wasVoice,
      });
    }
  };

  const handleApproveRequest = async (reqItem: PendingApprovalRequest) => {
    onPendingQueueChange((prev) => prev.filter((item) => item.id !== reqItem.id));
    await executeDispatch({
      id: reqItem.id,
      mode: reqItem.mode,
      prompt: reqItem.prompt,
      targetProviderId: reqItem.targetProviderId,
      targetModel: reqItem.targetModel,
      aspectRatio: reqItem.aspectRatio,
      attachments: reqItem.attachments,
      voiceSource: reqItem.voiceSource,
    });
  };

  const handleRejectRequest = async (reqItem: PendingApprovalRequest) => {
    onPendingQueueChange((prev) => prev.filter((item) => item.id !== reqItem.id));
    try {
      const res = await logRejectedRequest({
        providerId: reqItem.targetProviderId,
        mode: reqItem.mode,
        reason: `${reqItem.mode === 'image' ? 'Bildanfrage' : 'Textanfrage'} an ${PROVIDER_MAP[reqItem.targetProviderId].name} abgelehnt.`,
      });
      if (Array.isArray(res.auditLogs)) onAuditUpdate(res.auditLogs);
    } catch {
      // Non-blocking
    }
  };

  const updatePendingItem = (id: string, patch: Partial<PendingApprovalRequest>) => {
    onPendingQueueChange((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextPrompt = patch.prompt !== undefined ? patch.prompt : item.prompt;
        const nextProvider = patch.targetProviderId ?? item.targetProviderId;
        const nextState = safeProviders.find((p) => p.id === nextProvider);
        const nextDef = PROVIDER_MAP[nextProvider];
        const nextModel =
          patch.targetProviderId !== undefined
            ? item.mode === 'image'
              ? nextState?.selectedImageModel || nextDef.defaultImageModel || ''
              : nextState?.selectedModel || nextDef.defaultTextModel
            : patch.targetModel ?? item.targetModel;

        return {
          ...item,
          ...patch,
          prompt: nextPrompt,
          targetProviderId: nextProvider,
          targetModel: nextModel,
          dlpFindings: patch.prompt !== undefined ? scanDlpText(nextPrompt) : item.dlpFindings,
        };
      })
    );
  };

  const handleReadAloud = async (msg: ChatMessage) => {
    if (speakingMsgId === msg.id) {
      window.speechSynthesis?.cancel();
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msg.id);
    try {
      const res = await synthesizeSpeechRelay({
        text: msg.content,
        providerId: msg.providerId,
      });
      const audio = new Audio(res.audioDataUrl);
      audio.onended = () => setSpeakingMsgId(null);
      audio.onerror = () => setSpeakingMsgId(null);
      await audio.play();
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(msg.content);
        utterance.lang = 'de-DE';
        utterance.onend = () => setSpeakingMsgId(null);
        utterance.onerror = () => setSpeakingMsgId(null);
        window.speechSynthesis.speak(utterance);
      } else {
        setSpeakingMsgId(null);
      }
    }
  };

  const downloadImageDataUrl = (dataUrl: string, label: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    const safeSlug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'bild';
    a.download = `relais-${safeSlug}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const renderComposer = (centeredLayout: boolean) => (
    <div className={centeredLayout ? 'w-full max-w-2xl mx-auto space-y-3' : 'max-w-3xl mx-auto space-y-3'}>
      {errorBanner && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-rose-500/30 bg-rose-500/[0.08] text-xs text-rose-700 dark:text-rose-300">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="p-1 hover:opacity-75 shrink-0"
            aria-label="Fehlermeldung schließen"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {voiceBanner && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg border border-indigo-500/25 bg-indigo-500/[0.06] text-xs text-indigo-700 dark:text-indigo-300">
          <span>{voiceBanner}</span>
          <button
            type="button"
            onClick={() => setVoiceBanner(null)}
            className="p-1 hover:opacity-75 shrink-0"
            aria-label="Hinweis schließen"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mode + Model Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Custom Model Dropdown with direct "+ Weiteres Modell hinzufügen" right under active models */}
        <div className="relative" ref={modelMenuRef}>
          <button
            type="button"
            onClick={() => setModelMenuOpen((prev) => !prev)}
            className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141923] hover:border-indigo-500/50 text-xs font-medium text-slate-900 dark:text-slate-100 transition-colors whitespace-nowrap"
          >
            <ProviderGlyph providerId={effectiveProviderId} className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span>
              {usableProviders.length > 0 ? activeModelName : 'Modell verbinden'}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          {modelMenuOpen && (
            <div
              className={`absolute left-0 ${
                centeredLayout ? 'top-11' : 'bottom-11'
              } z-40 w-72 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141923] shadow-xl overflow-hidden`}
            >
              <div className="px-3.5 py-2 border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Deine freigeschalteten Modelle
              </div>
              <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
                {usableProviders.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                    Noch kein Modell freigeschaltet.
                  </div>
                ) : (
                  usableProviders.map((p) => {
                    const def = PROVIDER_MAP[p.id];
                    const modId =
                      mode === 'image'
                        ? p.selectedImageModel || def.defaultImageModel || def.defaultTextModel
                        : p.selectedModel;
                    const label = getReadableModelLabel(p.id, modId);
                    const selected = p.id === effectiveProviderId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onSelectProvider(p.id);
                          setModelMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left transition-colors ${
                          selected
                            ? 'bg-indigo-600/10 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ProviderGlyph providerId={p.id} className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{label}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {def.name}
                            </div>
                          </div>
                        </div>
                        {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
              <div className="p-1.5 border-t border-slate-200 dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    setModelMenuOpen(false);
                    onOpenAddModel(effectiveProviderId === 'gemini' ? 'openai' : 'gemini');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Weiteres Modell / API-Key hinzufügen</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {mode === 'image' && (
            <select
              aria-label="Bildformat"
              value={aspectRatio}
              onChange={(e) =>
                setAspectRatio(e.target.value as '1:1' | '16:9' | '4:3' | '3:4' | '9:16')
              }
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141923] text-xs font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              {ASPECT_RATIOS.map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setMode('text')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'text'
                  ? 'bg-white dark:bg-[#1A202E] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Text
            </button>
            <button
              type="button"
              disabled={!policy.allowImageGeneration}
              onClick={() => setMode('image')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                mode === 'image'
                  ? 'bg-white dark:bg-[#1A202E] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Bild</span>
            </button>
          </div>
        </div>
      </div>

      {/* Attached Vision / Reference Images */}
      {attachments.length > 0 && (
        <div className="flex items-center gap-2.5 flex-wrap">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="relative group w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-white/15"
            >
              <img
                src={att.dataUrl}
                alt={att.name || 'Anhang'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                onClick={() =>
                  setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                }
                aria-label="Anhang entfernen"
                className="absolute top-1 right-1 p-0.5 rounded bg-slate-950/80 text-white hover:bg-rose-600 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main Prompt Input Card */}
      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141923] focus-within:border-indigo-500/70 transition-colors shadow-xs">
          <textarea
            rows={centeredLayout ? 3 : 2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder={
              mode === 'image'
                ? 'Beschreibe das gewünschte Bild…'
                : 'Nachricht eingeben oder einsprechen…'
            }
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 pt-1">
            <div className="flex items-center gap-2 flex-wrap">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={(e) => handleFilePick(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title={mode === 'image' ? 'Referenzbild anhängen' : 'Bild anhängen'}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
              >
                <Paperclip className="w-3.5 h-3.5" />
                <span>Bild</span>
              </button>

              {policy.allowVoiceInput && (
                <VoiceRecorderControl
                  disabled={Boolean(sendingId)}
                  preferredProvider={effectiveProviderId}
                  hasStudioProvider={hasStudioAudioProvider}
                  onTranscriptReady={(text, meta) => {
                    setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
                    setVoiceSource(true);
                    if (meta) {
                      setVoiceBanner(
                        `Sprache erkannt (${meta.engine}${meta.latencyMs ? ` · ${meta.latencyMs} ms` : ''})`
                      );
                    }
                  }}
                  onAuditUpdate={onAuditUpdate}
                  onError={(msg) => setErrorBanner(msg)}
                />
              )}
            </div>

            <button
              type="submit"
              disabled={!prompt.trim() || Boolean(sendingId)}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{policy.requireApproval ? 'Prüfen & Senden' : 'Senden'}</span>
            </button>
          </div>
        </div>

        {liveDlpFindings.length > 0 && policy.dlpMode !== 'off' && (
          <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 px-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              DLP-Hinweis: {liveDlpFindings.map((f) => `${f.label} (${f.count})`).join(', ')}
            </span>
          </div>
        )}
      </form>
    </div>
  );

  const isEmpty = messages.length === 0 && !loadingMessages;

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* Main Chat Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {loadingMessages ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="flex items-center gap-2.5 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              <span>Lade Chatverlauf…</span>
            </div>
          </div>
        ) : isEmpty ? (
          <div className="flex-1 overflow-y-auto px-5 md:px-8 flex flex-col items-center justify-center py-10">
            <div className="w-full max-w-2xl space-y-8">
              <div className="space-y-3 text-center">
                <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-slate-950 dark:text-white [text-wrap:balance]">
                  {dashboardGreeting.trim() || 'Hallo, wie kann ich dir helfen?'}
                </h1>
                {dashboardAnnouncement.trim() && (
                  <div className="max-w-xl mx-auto px-4 py-2.5 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.06] text-xs leading-relaxed text-indigo-800 dark:text-indigo-200">
                    {dashboardAnnouncement.trim()}
                  </div>
                )}
              </div>

              {renderComposer(true)}

              {/* Visible Models Strip right below composer — with "+ Modell hinzufügen" */}
              <div className="pt-2 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
                  <span>Deine Modelle</span>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAddModel(effectiveProviderId === 'gemini' ? 'openai' : 'gemini')
                    }
                    className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Modell hinzufügen</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {usableProviders.map((p) => {
                    const def = PROVIDER_MAP[p.id];
                    const modId = p.selectedModel || def.defaultTextModel;
                    const label = getReadableModelLabel(p.id, modId);
                    const isSelected = p.id === effectiveProviderId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onSelectProvider(p.id)}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                          isSelected
                            ? 'border-indigo-500/60 bg-indigo-500/[0.07] text-slate-950 dark:text-white'
                            : 'border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ProviderGlyph providerId={p.id} className="w-4 h-4 text-indigo-500 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{label}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {def.name}
                            </div>
                          </div>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-indigo-500 shrink-0" />}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() =>
                      onOpenAddModel(effectiveProviderId === 'gemini' ? 'openai' : 'gemini')
                    }
                    className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:border-indigo-500/60 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors text-left"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">Weiteres Modell hinzufügen</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                        Nächsten API-Key verbinden
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
              <div className="max-w-3xl mx-auto space-y-6 pb-4">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const timeStr = new Date(msg.timestamp).toLocaleTimeString('de-DE', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <article
                      key={msg.id}
                      className="pb-6 border-b border-slate-200/80 dark:border-white/[0.06] last:border-b-0"
                    >
                      <div className="flex items-center justify-between gap-4 mb-2">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                          {isUser ? (
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              Du
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                              {msg.providerId && (
                                <ProviderGlyph
                                  providerId={msg.providerId}
                                  className="w-3.5 h-3.5 text-indigo-500"
                                />
                              )}
                              <span>
                                {msg.providerId && msg.model
                                  ? getReadableModelLabel(msg.providerId, msg.model)
                                  : msg.providerName || 'KI'}
                              </span>
                            </span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{timeStr}</span>
                          {typeof msg.latencyMs === 'number' && msg.latencyMs > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{msg.latencyMs} ms</span>
                            </>
                          )}
                          {msg.voiceSource && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Sprache</span>
                            </>
                          )}
                        </div>

                        {!isUser && !msg.error && (
                          <button
                            type="button"
                            onClick={() => handleReadAloud(msg)}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>{speakingMsgId === msg.id ? 'Stopp' : 'Vorlesen'}</span>
                          </button>
                        )}
                      </div>

                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2.5 mb-3">
                          {msg.attachments.map((att) => (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  dataUrl: att.dataUrl,
                                  prompt: att.name || 'Angehängtes Bild',
                                })
                              }
                              className="w-24 h-24 rounded-lg overflow-hidden border border-slate-200 dark:border-white/10"
                            >
                              <img
                                src={att.dataUrl}
                                alt={att.name || 'Angehängtes Bild'}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}

                      {msg.error ? (
                        <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/[0.06] text-sm text-rose-700 dark:text-rose-300">
                          {msg.error}
                        </div>
                      ) : (
                        <SafeMarkdown content={msg.content} />
                      )}

                      {msg.generatedImages && msg.generatedImages.length > 0 && (
                        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {msg.generatedImages.map((img, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden bg-slate-100 dark:bg-[#12161F]"
                            >
                              <div className="relative">
                                <img
                                  src={img.dataUrl}
                                  alt={img.prompt}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-auto max-h-[420px] object-contain bg-slate-950/30"
                                />
                                <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxImage({ dataUrl: img.dataUrl, prompt: img.prompt })
                                    }
                                    title="Vergrößern"
                                    className="p-2 rounded-lg bg-slate-950/75 text-white hover:bg-slate-900 transition-colors"
                                  >
                                    <ZoomIn className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => downloadImageDataUrl(img.dataUrl, img.prompt)}
                                    title="Herunterladen"
                                    className="p-2 rounded-lg bg-slate-950/75 text-white hover:bg-slate-900 transition-colors"
                                  >
                                    <Download className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                              <div className="px-3.5 py-2 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-end text-xs">
                                <button
                                  type="button"
                                  onClick={() => downloadImageDataUrl(img.dataUrl, img.prompt)}
                                  className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                  PNG sichern
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}

                {sendingId && (
                  <div className="flex items-center gap-3 py-3 text-sm text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                    <span>{activeModelName} antwortet…</span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            </div>

            <div className="shrink-0 border-t border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#10141C]/90 px-5 md:px-8 py-4">
              {renderComposer(false)}
            </div>
          </>
        )}
      </div>

      {/* Contextual Approval Queue Panel — slides in only when requests await approval */}
      {pendingQueue.length > 0 && (
        <aside className="w-full md:w-[350px] shrink-0 flex flex-col border-l border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#0E121A] min-h-0">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-white">
                Anfrage bestätigen
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Prüfen und an den gewählten Dienst senden
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-indigo-600 dark:text-indigo-400">
              {pendingQueue.length}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {pendingQueue.map((item) => {
              const selectable = safeProviders.filter((p) => {
                const hasKey = p.hasUserKey || (allowServerFallback && p.hasServerEnvKey);
                const allowed = safeAllowed.includes(p.id);
                if (!p.enabled || !hasKey || !allowed) return false;
                if (item.mode === 'image') return PROVIDER_MAP[p.id]?.capabilities.includes('image');
                return true;
              });

              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141923] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-900 dark:text-white">
                      {item.mode === 'image' ? 'Bildanfrage' : 'Textanfrage'}
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(item.createdAt).toLocaleTimeString('de-DE', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <textarea
                    rows={3}
                    value={item.prompt}
                    onChange={(e) => updatePendingItem(item.id, { prompt: e.target.value })}
                    className="w-full resize-none rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D1118] px-3 py-2 text-xs leading-relaxed text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                  />

                  <div className="space-y-1">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                      Senden an
                    </label>
                    <select
                      value={item.targetProviderId}
                      onChange={(e) =>
                        updatePendingItem(item.id, {
                          targetProviderId: e.target.value as ProviderId,
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1118] text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                    >
                      {selectable.map((p) => (
                        <option key={p.id} value={p.id}>
                          {PROVIDER_MAP[p.id].name} —{' '}
                          {getReadableModelLabel(
                            p.id,
                            item.mode === 'image'
                              ? p.selectedImageModel || PROVIDER_MAP[p.id].defaultImageModel || ''
                              : p.selectedModel
                          )}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="text-[11px]">
                    {item.dlpFindings.length > 0 ? (
                      <div className="text-amber-600 dark:text-amber-400">
                        DLP: {item.dlpFindings.map((f) => `${f.label} (${f.count})`).join(', ')}
                      </div>
                    ) : (
                      <div className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Geprüft</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(sendingId) || !item.prompt.trim()}
                      onClick={() => handleApproveRequest(item)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Akzeptieren</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRejectRequest(item)}
                      className="inline-flex items-center justify-center gap-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/30 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Ablehnen</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Fullscreen Image Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-6"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="max-w-4xl w-full bg-[#12161F] border border-white/10 rounded-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-white/10">
              <p className="text-xs text-slate-300 truncate">{lightboxImage.prompt}</p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadImageDataUrl(lightboxImage.dataUrl, lightboxImage.prompt)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-500 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Herunterladen</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                  aria-label="Schließen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 flex items-center justify-center bg-black/40">
              <img
                src={lightboxImage.dataUrl}
                alt={lightboxImage.prompt}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] w-auto object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
