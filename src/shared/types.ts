export type ProviderId =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'mistral'
  | 'openrouter'
  | 'groq'
  | 'xai'
  | 'deepseek'
  | 'perplexity'
  | 'custom';

export type ProviderCapability = 'text' | 'vision' | 'image' | 'audio' | 'tts';

export interface ProviderModelOption {
  id: string;
  label: string;
  capabilities: ProviderCapability[];
  note?: string;
}

export interface ProviderDefinition {
  id: ProviderId;
  name: string;
  vendor: string;
  region: string;
  endpointHost: string;
  keyPrefixHint: string;
  description: string;
  capabilities: ProviderCapability[];
  defaultTextModel: string;
  defaultImageModel?: string;
  defaultAudioModel?: string;
  textModels: ProviderModelOption[];
  imageModels: ProviderModelOption[];
  docsUrl: string;
  supportsCustomUrl?: boolean;
}

export interface ProviderRuntimeState {
  id: ProviderId;
  enabled: boolean;
  hasUserKey: boolean;
  hasServerEnvKey: boolean;
  keyPreview: string | null;
  selectedModel: string;
  selectedImageModel: string | null;
  customBaseUrl: string;
  lastTestedAt: string | null;
  lastLatencyMs: number | null;
  connectionStatus: 'unconfigured' | 'ready' | 'verified' | 'error';
  lastError: string | null;
}

export type DlpMode = 'off' | 'warn' | 'redact' | 'block';

export interface MdmPolicy {
  organizationName: string;
  deviceGroup: string;
  requireApproval: boolean;
  enforceServerRelayOnly: boolean;
  blockDirectPortalAccess: boolean;
  zeroRetentionHeaders: boolean;
  dlpMode: DlpMode;
  allowedProviders: ProviderId[];
  maxPromptLength: number;
  allowImageGeneration: boolean;
  allowVoiceInput: boolean;
  allowServerFallback: boolean;
}

export interface DlpFinding {
  type: 'email' | 'iban' | 'secret' | 'phone' | 'card';
  label: string;
  matchPreview: string;
  count: number;
}

export interface ChatImageAttachment {
  id: string;
  mimeType: string;
  dataUrl: string;
  name?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  providerId?: ProviderId;
  providerName?: string;
  model?: string;
  mode?: 'text' | 'image';
  latencyMs?: number;
  attachments?: ChatImageAttachment[];
  generatedImages?: {
    dataUrl: string;
    mimeType: string;
    prompt: string;
    revisedPrompt?: string;
  }[];
  dlpRedacted?: boolean;
  dlpFindings?: DlpFinding[];
  voiceSource?: boolean;
  error?: string;
}

export interface PendingApprovalRequest {
  id: string;
  createdAt: string;
  mode: 'text' | 'image';
  prompt: string;
  targetProviderId: ProviderId;
  targetModel: string;
  aspectRatio?: '1:1' | '16:9' | '4:3' | '3:4' | '9:16';
  attachments: ChatImageAttachment[];
  dlpFindings: DlpFinding[];
  voiceSource: boolean;
  status: 'pending' | 'approved' | 'rejected';
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: 'chat_sent' | 'image_generated' | 'audio_transcribed' | 'request_blocked' | 'request_rejected' | 'policy_updated' | 'provider_tested';
  providerId?: ProviderId;
  model?: string;
  status: 'ok' | 'blocked' | 'error' | 'rejected';
  latencyMs?: number;
  dlpFlags: string[];
  summary: string;
  relayRoute: string;
}

export interface GatewayStateResponse {
  sessionId: string;
  providers: ProviderRuntimeState[];
  policy: MdmPolicy;
  auditLogs: AuditLogEntry[];
  serverRelayOrigin: string;
}
