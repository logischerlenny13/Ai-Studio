import { ExternalLink, Terminal } from 'lucide-react';
import type { ProviderGuide } from '../shared/providerGuides';

interface ApiKeyGuideCardProps {
  guide: ProviderGuide;
  compact?: boolean;
}

export function ApiKeyGuideCard({ guide, compact = false }: ApiKeyGuideCardProps) {
  return (
    <div
      className={`rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#0D1118] ${
        compact ? 'p-3.5 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          {guide.title}
        </h3>
        {guide.portalUrl && (
          <a
            href={guide.portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
          >
            <span>{guide.portalLabel || 'API-Portal öffnen'}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>

      <ol className="list-decimal pl-4 space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        {guide.steps.map((step, index) => (
          <li key={index}>{step}</li>
        ))}
      </ol>

      {guide.terminalHint && (
        <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-950 text-slate-200 px-3 py-2 text-[11px] font-mono overflow-x-auto flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <code className="whitespace-nowrap">{guide.terminalHint}</code>
        </div>
      )}

      {guide.costHint && (
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-white/[0.06]">
          {guide.costHint}
        </p>
      )}
    </div>
  );
}
