import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface SafeMarkdownProps {
  content: string;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  // Split inline code, bold, and italic safely into React elements (zero raw HTML injection)
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 font-mono text-[13px] text-slate-900 dark:text-slate-100"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-950 dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      return (
        <em key={idx} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted sandbox
    }
  };

  return (
    <div className="my-3 rounded-lg border border-slate-200 dark:border-white/10 overflow-hidden bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/10 bg-white/[0.03] text-xs text-slate-400">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Kopiert' : 'Kopieren'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono text-slate-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function SafeMarkdown({ content }: SafeMarkdownProps) {
  const segments = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 break-words">
      {segments.map((segment, segIdx) => {
        if (segment.startsWith('```') && segment.endsWith('```')) {
          const inner = segment.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const language = firstNewline >= 0 ? inner.slice(0, firstNewline).trim() : '';
          const code = firstNewline >= 0 ? inner.slice(firstNewline + 1) : inner;
          return <CodeBlock key={segIdx} language={language} code={code.replace(/\n$/, '')} />;
        }

        const lines = segment.split('\n');
        const blocks: React.ReactNode[] = [];
        let listItems: { ordered: boolean; items: string[] } | null = null;

        const flushList = (keyBase: string) => {
          if (!listItems) return;
          if (listItems.ordered) {
            blocks.push(
              <ol key={keyBase} className="list-decimal pl-5 space-y-1.5 my-2">
                {listItems.items.map((item, i) => (
                  <li key={i}>{renderInlineFormatting(item)}</li>
                ))}
              </ol>
            );
          } else {
            blocks.push(
              <ul key={keyBase} className="list-disc pl-5 space-y-1.5 my-2">
                {listItems.items.map((item, i) => (
                  <li key={i}>{renderInlineFormatting(item)}</li>
                ))}
              </ul>
            );
          }
          listItems = null;
        };

        lines.forEach((line, lineIdx) => {
          const trimmed = line.trim();
          const key = `${segIdx}-${lineIdx}`;

          if (!trimmed) {
            flushList(`${key}-flush`);
            return;
          }

          const ulMatch = /^[-*•]\s+(.*)$/.exec(trimmed);
          const olMatch = /^\d+\.\s+(.*)$/.exec(trimmed);

          if (ulMatch) {
            if (!listItems || listItems.ordered) {
              flushList(`${key}-sw`);
              listItems = { ordered: false, items: [] };
            }
            listItems.items.push(ulMatch[1]);
            return;
          }

          if (olMatch) {
            if (!listItems || !listItems.ordered) {
              flushList(`${key}-sw`);
              listItems = { ordered: true, items: [] };
            }
            listItems.items.push(olMatch[1]);
            return;
          }

          flushList(`${key}-pre`);

          if (trimmed.startsWith('### ')) {
            blocks.push(
              <h4 key={key} className="font-display font-semibold text-base text-slate-950 dark:text-white pt-2">
                {renderInlineFormatting(trimmed.slice(4))}
              </h4>
            );
          } else if (trimmed.startsWith('## ')) {
            blocks.push(
              <h3 key={key} className="font-display font-semibold text-lg text-slate-950 dark:text-white pt-2">
                {renderInlineFormatting(trimmed.slice(3))}
              </h3>
            );
          } else if (trimmed.startsWith('# ')) {
            blocks.push(
              <h2 key={key} className="font-display font-bold text-xl text-slate-950 dark:text-white pt-2">
                {renderInlineFormatting(trimmed.slice(2))}
              </h2>
            );
          } else {
            blocks.push(<p key={key}>{renderInlineFormatting(trimmed)}</p>);
          }
        });

        flushList(`${segIdx}-end`);
        return <React.Fragment key={segIdx}>{blocks}</React.Fragment>;
      })}
    </div>
  );
}
