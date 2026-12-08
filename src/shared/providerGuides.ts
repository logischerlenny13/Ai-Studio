import type { ProviderId } from './types';

export interface ProviderGuide {
  providerId: ProviderId;
  title: string;
  portalUrl: string;
  portalLabel: string;
  costHint: string;
  steps: string[];
  terminalHint?: string;
}

export const DEFAULT_PROVIDER_GUIDES: Record<ProviderId, ProviderGuide> = {
  gemini: {
    providerId: 'gemini',
    title: 'So bekommst du deinen Google Gemini API-Schlüssel',
    portalUrl: 'https://aistudio.google.com/apikey',
    portalLabel: 'Google AI Studio öffnen',
    costHint: 'Kostenloser Einstieg (Free Tier) für Textmodelle verfügbar; für hohe Limits/Bildmodelle Abrechnungskonto aktivieren.',
    steps: [
      'Öffne aistudio.google.com/apikey und melde dich mit deinem Google-Konto an.',
      'Klicke oben auf „API-Schlüssel erstellen“ (Create API key) und wähle ein Projekt aus oder erstelle ein neues.',
      'Kopiere den generierten Schlüssel (beginnt mit AIza…).',
      'Füge den Schlüssel hier im Feld ein und speichere ihn — danach stehen Gemini 4 Hydrogen, Gemini 4 Neon und Bildmodelle bereit.',
    ],
  },
  openai: {
    providerId: 'openai',
    title: 'So bekommst du deinen OpenAI (ChatGPT) API-Schlüssel',
    portalUrl: 'https://platform.openai.com/api-keys',
    portalLabel: 'OpenAI Platform öffnen',
    costHint: 'Hinweis: ChatGPT Plus deckt die API nicht ab — unter Billing (platform.openai.com/settings/organization/billing) wird API-Guthaben benötigt.',
    steps: [
      'Öffne platform.openai.com/api-keys und melde dich mit deinem OpenAI-Konto an (oder registriere dich neu).',
      'Hinterlege unter „Billing“ ein kleines API-Guthaben (z. B. 5 €), damit Anfragen nicht abgelehnt werden.',
      'Klicke auf „+ Create new secret key“, vergib einen Namen (z. B. „Relais“) und bestätige.',
      'Kopiere den Schlüssel sofort (beginnt mit sk-proj-… oder sk-…) und füge ihn hier ein — er wird nur einmal angezeigt.',
    ],
  },
  anthropic: {
    providerId: 'anthropic',
    title: 'So bekommst du deinen Anthropic (Claude) API-Schlüssel',
    portalUrl: 'https://console.anthropic.com/settings/keys',
    portalLabel: 'Anthropic Console öffnen',
    costHint: 'API-Credits werden separat vom Claude-Pro-Abo unter Plans & Billing geladen.',
    steps: [
      'Öffne console.anthropic.com und melde dich an oder erstelle ein Entwicklerkonto.',
      'Lade unter „Billing“ API-Credits auf.',
      'Navigiere zu „API Keys“ und klicke auf „+ Create Key“.',
      'Kopiere den erzeugten Schlüssel (beginnt mit sk-ant-…) und füge ihn hier ein.',
    ],
  },
  mistral: {
    providerId: 'mistral',
    title: 'So bekommst du deinen Mistral AI (EU) API-Schlüssel',
    portalUrl: 'https://console.mistral.ai/api-keys/',
    portalLabel: 'Mistral Console öffnen',
    costHint: 'EU-Server (Paris); kostenloses Experimentier-Kontingent nach Telefonverifizierung verfügbar.',
    steps: [
      'Öffne console.mistral.ai und erstelle ein kostenloses Konto.',
      'Wähle im Menü „API Keys“ (ggf. zuerst kostenlosen Plan unter „Billing / Experiment“ aktivieren).',
      'Klicke auf „Create new key“, gib einen Namen ein und bestätige.',
      'Kopiere den Schlüssel direkt in dieses Feld.',
    ],
  },
  openrouter: {
    providerId: 'openrouter',
    title: 'So bekommst du deinen OpenRouter Multi-Modell-Schlüssel',
    portalUrl: 'https://openrouter.ai/keys',
    portalLabel: 'OpenRouter Keys öffnen',
    costHint: 'Ein Schlüssel für 200+ Modelle (inkl. kostenloser :free-Modelle sowie GPT-4o, Claude & Llama).',
    steps: [
      'Öffne openrouter.ai/keys und melde dich an (z. B. mit Google oder E-Mail).',
      'Klicke auf „Create Key“, vergib einen Namen und optional ein Kostenlimit.',
      'Kopiere den Schlüssel (beginnt mit sk-or-v1-…).',
      'Füge ihn hier ein — optional kannst du unter „Anbieter & Keys“ auch eigene OpenRouter-Modell-IDs eintragen.',
    ],
  },
  groq: {
    providerId: 'groq',
    title: 'So bekommst du deinen Groq Cloud API-Schlüssel',
    portalUrl: 'https://console.groq.com/keys',
    portalLabel: 'Groq Console öffnen',
    costHint: 'Großzügiger kostenloser Tarif für Llama 3.3 & extrem schnelle Whisper-Spracherkennung.',
    steps: [
      'Öffne console.groq.com/keys und melde dich an.',
      'Klicke auf „Create API Key“ und vergib einen Namen.',
      'Kopiere den Schlüssel (beginnt mit gsk_…) und füge ihn hier ein.',
    ],
  },
  xai: {
    providerId: 'xai',
    title: 'So bekommst du deinen xAI (Grok) API-Schlüssel',
    portalUrl: 'https://console.x.ai/',
    portalLabel: 'xAI Console öffnen',
    costHint: 'Erfordert xAI-API-Konto mit hinterlegtem Guthaben für Grok-Text- und Bildmodelle.',
    steps: [
      'Öffne console.x.ai und melde dich mit deinem X- oder xAI-Konto an.',
      'Gehe im linken Menü auf „API Keys“ und klicke auf „Create API Key“.',
      'Kopiere den Schlüssel (beginnt mit xai-…) und füge ihn hier ein.',
    ],
  },
  deepseek: {
    providerId: 'deepseek',
    title: 'So bekommst du deinen DeepSeek API-Schlüssel',
    portalUrl: 'https://platform.deepseek.com/api_keys',
    portalLabel: 'DeepSeek Platform öffnen',
    costHint: 'Sehr günstige Pay-as-you-go API-Preise für DeepSeek V3 & R1.',
    steps: [
      'Öffne platform.deepseek.com/api_keys und melde dich an.',
      'Lade unter „Top up“ ein kleines Guthaben auf.',
      'Klicke auf „Create new API key“, kopiere den Schlüssel (sk-…) und füge ihn hier ein.',
    ],
  },
  perplexity: {
    providerId: 'perplexity',
    title: 'So bekommst du deinen Perplexity API-Schlüssel',
    portalUrl: 'https://www.perplexity.ai/settings/api',
    portalLabel: 'Perplexity API öffnen',
    costHint: 'Bietet Sonar-Modelle mit integrierter Live-Websuche (API-Credits erforderlich).',
    steps: [
      'Öffne perplexity.ai/settings/api in deinem Konto.',
      'Hinterlege unter „API“ eine Zahlungsmethode oder Credits.',
      'Klicke auf „Generate“ und kopiere den Schlüssel (beginnt mit pplx-…).',
    ],
  },
  custom: {
    providerId: 'custom',
    title: 'Eigener Server, Firmen-Proxy oder Terminal-Endpunkt (HTTPS)',
    portalUrl: '',
    portalLabel: '',
    costHint: 'Funktioniert mit Azure OpenAI Proxy, LiteLLM, vLLM oder eigenem Ollama-Server hinter einem öffentlichen HTTPS-Reverse-Proxy.',
    steps: [
      'Stelle deinen OpenAI-kompatiblen Server (z. B. LiteLLM, vLLM oder Ollama via Cloudflare Tunnel / Caddy / Nginx) über eine öffentliche HTTPS-Adresse bereit.',
      'Trage die vollständige Basis-URL inklusive /v1 ein (z. B. https://ki.deine-firma.de/v1).',
      'Trage deinen konfigurierten Bearer-API-Schlüssel ein und wähle die Modell-ID (z. B. llama-3.3-70b).',
    ],
    terminalHint: 'curl https://ki.deine-firma.de/v1/models -H "Authorization: Bearer DEIN_TOKEN"',
  },
};

export interface ProviderGuideOverrideData {
  providerId: ProviderId;
  title: string;
  portalUrl: string;
  stepsText: string;
}

export function resolveProviderGuide(
  providerId: ProviderId,
  overrides: Partial<Record<ProviderId, ProviderGuideOverrideData>>
): ProviderGuide {
  const base = DEFAULT_PROVIDER_GUIDES[providerId];
  const override = overrides[providerId];
  if (!override) return base;

  const customSteps = override.stepsText
    .split('\n')
    .map((line) => line.replace(/^\d+[.)]\s*/, '').trim())
    .filter(Boolean);

  return {
    ...base,
    title: override.title.trim() || base.title,
    portalUrl: override.portalUrl.trim() || base.portalUrl,
    steps: customSteps.length > 0 ? customSteps : base.steps,
  };
}
