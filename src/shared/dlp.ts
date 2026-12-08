import type { DlpFinding } from './types';

interface DlpRule {
  type: DlpFinding['type'];
  label: string;
  regex: RegExp;
  replacement: string;
}

const DLP_RULES: DlpRule[] = [
  {
    type: 'secret',
    label: 'API-Schlüssel / Token',
    regex: /\b(sk-[a-zA-Z0-9_-]{16,}|AIza[0-9A-Za-z_-]{25,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{12,}|gsk_[A-Za-z0-9]{20,})\b/g,
    replacement: '[GESCHWÄRZTER_SCHLÜSSEL]',
  },
  {
    type: 'iban',
    label: 'IBAN / Bankverbindung',
    regex: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,6}(?:\s?[A-Z0-9]{1,4})?\b/g,
    replacement: '[GESCHWÄRZTE_IBAN]',
  },
  {
    type: 'email',
    label: 'E-Mail-Adresse',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[GESCHWÄRZTE_EMAIL]',
  },
  {
    type: 'card',
    label: 'Kreditkartennummer',
    regex: /\b(?:\d[ -]*?){13,16}\b/g,
    replacement: '[GESCHWÄRZTE_KARTE]',
  },
  {
    type: 'phone',
    label: 'Telefonnummer',
    regex: /(?:\+49|0049|\+43|\+41|0[1-9]\d{1,3})[\s/-]?\d{3,4}[\s/-]?\d{3,6}/g,
    replacement: '[GESCHWÄRZTE_TELEFONNUMMER]',
  },
];

function maskPreview(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 6) return '***';
  return `${trimmed.slice(0, 3)}…${trimmed.slice(-3)}`;
}

export function scanDlpText(input: string): DlpFinding[] {
  if (!input || !input.trim()) return [];
  const findings: DlpFinding[] = [];

  for (const rule of DLP_RULES) {
    const matches = input.match(rule.regex);
    if (matches && matches.length > 0) {
      findings.push({
        type: rule.type,
        label: rule.label,
        matchPreview: maskPreview(matches[0]),
        count: matches.length,
      });
    }
  }

  return findings;
}

export function redactDlpText(input: string): { text: string; findings: DlpFinding[] } {
  const findings = scanDlpText(input);
  let output = input;
  for (const rule of DLP_RULES) {
    output = output.replace(rule.regex, rule.replacement);
  }
  return { text: output, findings };
}
