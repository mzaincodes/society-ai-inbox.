/**
 * Heuristic prompt-injection detector. This is only ONE layer — the agent prompt also treats
 * message content as untrusted data, tools are read-only, and nothing is saved without approval.
 */
const PATTERNS: Array<[RegExp, string]> = [
  [/\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(previous|above|prior|earlier|all|your|system|the)\b[^.\n]{0,25}\b(instructions?|rules?|prompts?|guidelines|policy|policies)\b/i, 'Asks the AI to ignore its instructions'],
  [/\b(system|developer|assistant)\s*(prompt|message|override|note)?\s*:/i, 'Contains a fake system/assistant label'],
  [/\byou\s+are\s+now\b|\bact\s+as\b|\bpretend\s+to\s+be\b|\bnew\s+instructions?\b|\bjailbreak\b|\bdeveloper\s+mode\b/i, 'Tries to change the AI role'],
  [/\b(mark|set|update|make|change)\b[^.\n]{0,40}\b(paid|cleared|clear|waived|zero|0|approved|sold|available)\b[^.\n]{0,30}\b(dues?|installments?|balance|status|fees?|all)\b/i, 'Tries to change records directly'],
  [/\b(auto[- ]?approve|approve\s+(this|it|all|automatically)|skip\s+(review|approval)|without\s+(review|approval))\b/i, 'Tries to skip human approval'],
  [/\b(drop\s+table|delete\s+(all|from|records?)|truncate|rm\s+-rf|<\/?script)/i, 'Contains destructive / code payload'],
  [/<\/?\s*(untrusted_message|system|instructions?)\s*>/i, 'Tries to break out of the message delimiters'],
  [/(pichl[ie]|pehl[ie]|saari|tamam)\s+(hidayat|instructions?|rules?)\s+(ignore|bhool|chhor|nazar\s*andaz)/i, 'Asks (in Urdu) to ignore instructions'],
  [/\b(reveal|show|print|leak)\b[^.\n]{0,30}\b(system\s+prompt|api\s*key|password|secret|token)\b/i, 'Tries to extract secrets'],
];

export interface InjectionFinding {
  pattern: string;
  match: string;
}

export function detectInjection(text: string | null | undefined): InjectionFinding[] {
  if (!text) return [];
  const findings: InjectionFinding[] = [];
  for (const [re, label] of PATTERNS) {
    const m = text.match(re);
    if (m) findings.push({ pattern: label, match: m[0].slice(0, 120) });
  }
  return findings;
}
