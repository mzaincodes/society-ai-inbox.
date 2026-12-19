/**
 * Deterministic normalisers. The LLM extracts the raw phrase ("44 lac", "0321-4455667",
 * "plot no 118 block A"); these functions convert it. Keeping this in code (not in the
 * prompt) is a big part of the accuracy strategy — see REQUIREMENTS.md §5.6.
 */

const UNIT_MULTIPLIERS: Array<[RegExp, number]> = [
  [/^(arab)$/, 1_000_000_000],
  [/^(crore|crores|cr|karor|karore|karod|crore\.|cror)$/, 10_000_000],
  [/^(million|millions|mn|m)$/, 1_000_000],
  [/^(lac|lacs|lakh|lakhs|lak|lacks|lk|l|lakh\.|lac\.)$/, 100_000],
  [/^(thousand|thousands|k|hazar|hazaar|hzr|hazār)$/, 1_000],
];

const URDU_NUMBER_WORDS: Record<string, number> = {
  ek: 1, aik: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chay: 6, chhe: 6, che: 6, chhay: 6, six: 6,
  saat: 7, seven: 7, aath: 8, ath: 8, eight: 8, nau: 9, nine: 9, das: 10, dus: 10, ten: 10,
  gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17,
  atharah: 18, unees: 19, bees: 20, twenty: 20, pachees: 25, tees: 30, thirty: 30,
  chalees: 40, forty: 40, pachas: 50, pachaas: 50, fifty: 50, saath: 60, sattar: 70,
  assi: 80, nabbe: 90, sau: 100, hundred: 100,
  dedh: 1.5, derh: 1.5, dhai: 2.5, dhaai: 2.5, adhai: 2.5, sawa: 1.25, sadhe: 0,
};

function unitMultiplier(token: string): number | null {
  const t = token.toLowerCase().replace(/[.,]$/, '');
  for (const [re, mult] of UNIT_MULTIPLIERS) if (re.test(t)) return mult;
  return null;
}


/**
 * Voice-note transcripts often come back in Devanagari ("50 हजार") or Urdu script ("پچاس ہزار").
 * Map native digits and the common amount words to their Roman-Urdu spelling before parsing.
 */
const SCRIPT_WORDS: Array<[string, string]> = [
  // Devanagari (nukta stripped first)
  ['हजार', 'hazar'], ['लाख', 'lakh'], ['करोड', 'crore'], ['रुपये', 'rupay'], ['रुपए', 'rupay'], ['रुपया', 'rupay'],
  ['एक', 'ek'], ['दो', 'do'], ['तीन', 'teen'], ['चार', 'char'], ['पांच', 'panch'], ['पाँच', 'panch'], ['छह', 'chhe'], ['सात', 'saat'],
  ['आठ', 'aath'], ['नौ', 'nau'], ['दस', 'das'], ['बीस', 'bees'], ['पच्चीस', 'pachees'], ['तीस', 'tees'], ['चालीस', 'chalees'],
  ['पचास', 'pachas'], ['साठ', 'saath'], ['सत्तर', 'sattar'], ['अस्सी', 'assi'], ['नब्बे', 'nabbe'], ['सौ', 'sau'], ['डेढ', 'dedh'], ['ढाई', 'dhai'],
  // Urdu script
  ['ہزار', 'hazar'], ['لاکھ', 'lakh'], ['لاکہ', 'lakh'], ['کروڑ', 'crore'], ['روپے', 'rupay'], ['روپیہ', 'rupay'],
  ['ایک', 'ek'], ['دو', 'do'], ['تین', 'teen'], ['چار', 'char'], ['پانچ', 'panch'], ['دس', 'das'], ['بیس', 'bees'], ['پچیس', 'pachees'],
  ['تیس', 'tees'], ['چالیس', 'chalees'], ['پچاس', 'pachas'], ['ساٹھ', 'saath'], ['ستر', 'sattar'], ['اسی', 'assi'], ['سو', 'sau'], ['ڈیڑھ', 'dedh'], ['ڈھائی', 'dhai'],
];

export function romanizeNumerals(input: string): string {
  let t = input.normalize('NFC').replace(/\u093C/g, ''); // drop Devanagari nukta (ज़ → ज)
  t = t.replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x0966)); // Devanagari digits
  t = t.replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0)); // Extended Arabic-Indic (Urdu)
  t = t.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660)); // Arabic-Indic
  t = t.replace(/\u066C/g, ','); // Arabic thousands separator
  // longest words first so "पच्चीस" wins over "पच"
  for (const [w, r] of [...SCRIPT_WORDS].sort((a, b) => b[0].length - a[0].length)) t = t.split(w).join(` ${r} `);
  return t;
}

/** Parse a Pakistani-style amount phrase to whole PKR. Returns null when nothing numeric is found. */
export function parseAmountPKR(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input) : null;
  let text = romanizeNumerals(String(input)).toLowerCase().trim();
  if (!text) return null;
  text = text
    .replace(/(pkr|rs\.?|rupees?|rupay|rupaye|\/-)/g, ' ')
    .replace(/(\d),(?=\d)/g, '$1') // 44,00,000 → 4400000
    .replace(/(\d)\s*(lac|lakh|lacs|lakhs|crore|cr|k|m|mn)\b/g, '$1 $2')
    .replace(/[^a-z0-9.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const tokens = text.split(' ');
  let total = 0;
  let found = false;
  let pending: number | null = null;

  const flush = (mult = 1) => {
    if (pending !== null) {
      total += pending * mult;
      pending = null;
      found = true;
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (/^\d+(\.\d+)?$/.test(tok)) {
      flush();
      pending = parseFloat(tok);
      continue;
    }
    if (tok in URDU_NUMBER_WORDS && URDU_NUMBER_WORDS[tok] > 0) {
      // "do crore", "dhai lakh"
      flush();
      pending = URDU_NUMBER_WORDS[tok];
      continue;
    }
    const mult = unitMultiplier(tok);
    if (mult !== null && pending !== null) {
      flush(mult);
      continue;
    }
  }
  flush();
  return found ? Math.round(total) : null;
}

/** "75 se 80 lac", "75-80 lakh", "between 70 and 75 lac", "around 40 lakh" → {min,max} */
export function parseAmountRange(input: unknown): { min: number | null; max: number | null; approximate: boolean } {
  if (input === null || input === undefined) return { min: null, max: null, approximate: false };
  const raw = String(input).toLowerCase();
  const approximate = /(around|about|approx|lagbhag|taqreeban|takriban|tak|upto|up to|~|kareeb|qareeb)/.test(raw);
  const parts = raw.split(/\s*(?:\bse\b|\bto\b|\btak\b|\band\b|\bor\b|-|–|—)\s*/).filter((p) => /\d|ek|do|teen|dhai|dedh/.test(p));
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    const unitMatch = last.match(/(lac|lakh|lacs|lakhs|crore|cr|k|million|m)\b/);
    let first = parts[0];
    if (!/(lac|lakh|crore|cr|k|million|m)\b/.test(first) && unitMatch) first = `${first} ${unitMatch[1]}`;
    const a = parseAmountPKR(first);
    const b = parseAmountPKR(last);
    if (a !== null && b !== null) return { min: Math.min(a, b), max: Math.max(a, b), approximate };
  }
  const single = parseAmountPKR(raw);
  return { min: single, max: single, approximate };
}

/** Normalise a Pakistani phone number to E.164 (+923XXXXXXXXX). Returns null if it does not look valid. */
export function normalizePhone(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  let digits = raw.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('0092')) digits = digits.slice(2);
  if (digits.startsWith('92') && digits.length === 12) return `+${digits}`;
  if (digits.startsWith('03') && digits.length === 11) return `+92${digits.slice(1)}`;
  if (digits.startsWith('3') && digits.length === 10) return `+92${digits}`;
  // landline e.g. 042-35123456
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) return `+92${digits.slice(1)}`;
  return null;
}

/** "A-118", "a118", "A 118", "plot 118 block A", "118-A", "Block-A/118" → "A-118" */
export function normalizePlotId(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const s = raw.toUpperCase().replace(/[#:]/g, ' ').replace(/\s+/g, ' ');
  let m = s.match(/BLOCK\s*-?\s*([A-Z])\b.*?(?:PLOT|NO\.?|NUMBER)?\s*-?\s*(\d{1,4})/);
  if (m) return `${m[1]}-${parseInt(m[2], 10)}`;
  m = s.match(/(?:PLOT\s*(?:NO\.?|NUMBER)?\s*)?(\d{1,4})\s*(?:,|\s)?\s*BLOCK\s*-?\s*([A-Z])\b/);
  if (m) return `${m[2]}-${parseInt(m[1], 10)}`;
  m = s.match(/\b([A-Z])\s*[-\/\s]?\s*(\d{1,4})\b/);
  if (m) return `${m[1]}-${parseInt(m[2], 10)}`;
  m = s.match(/\b(\d{1,4})\s*[-\/\s]?\s*([A-Z])\b/);
  if (m) return `${m[2]}-${parseInt(m[1], 10)}`;
  return null;
}

/** Extract every plot id mentioned in free text. */
export function findPlotIds(text: string): string[] {
  const out = new Set<string>();
  const re = /\b([A-Ea-e])\s?-\s?(\d{1,4})\b|\b([A-Ea-e])(\d{2,4})\b|block\s*([A-Ea-e])\s*(?:plot\s*(?:no\.?)?\s*)?(\d{1,4})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const block = (m[1] || m[3] || m[5]).toUpperCase();
    const num = parseInt(m[2] || m[4] || m[6], 10);
    out.add(`${block}-${num}`);
  }
  return [...out];
}

/** Size text → marla.  "1 kanal" → 20, "10 marla" → 10, "2 kanal" → 40 */
export function parseSizeMarla(input: unknown): number | null {
  if (input === null || input === undefined || input === '') return null;
  if (typeof input === 'number') return Number.isFinite(input) && input > 0 ? input : null;
  const s = String(input).toLowerCase();
  const n = parseAmountPKR(s.replace(/(marla|kanal|kanaal|kenal)/g, ' '));
  if (n === null || n <= 0) return null;
  if (/kana+l|kenal/.test(s)) return n * 20;
  return n;
}

/** Accept "YYYY-MM-DD" (or full ISO) → "YYYY-MM-DD"; "YYYY-MM" → last day of that month. */
export function normalizeIsoDate(input: unknown): { date: string | null; approximate: boolean } {
  if (input === null || input === undefined || input === '') return { date: null, approximate: false };
  const s = String(input).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!Number.isNaN(dt.getTime())) return { date: dt.toISOString().slice(0, 10), approximate: false };
  }
  m = s.match(/^(\d{4})-(\d{2})$/);
  if (m) {
    const last = new Date(Date.UTC(+m[1], +m[2], 0));
    return { date: last.toISOString().slice(0, 10), approximate: true };
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return { date: parsed.toISOString().slice(0, 10), approximate: false };
  return { date: null, approximate: false };
}

/** CNIC 13 digits → 12345-1234567-1 */
export function normalizeCnic(input: unknown): string | null {
  if (!input) return null;
  const digits = String(input).replace(/\D/g, '');
  if (digits.length !== 13) return null;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function formatPKR(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return `PKR ${n.toLocaleString('en-PK')}`;
}

/** Friendly lakh notation for messages: 4400000 → "44 lac" */
export function toLac(n: number): string {
  if (n >= 10_000_000) return `${+(n / 10_000_000).toFixed(2)} crore`;
  if (n >= 100_000) return `${+(n / 100_000).toFixed(2)} lac`;
  return n.toLocaleString('en-PK');
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/**
 * Find "3 Nov", "5 Dec ko", "25th December", "Dec 5" in free text → ISO dates.
 * The year is taken from `ref`. With `past: true` (payments already made), a date that would fall
 * after `ref` moves to the previous year.
 */
export function findDayMonthDates(text: string | null | undefined, ref: Date, opts: { past?: boolean } = {}): string[] {
  if (!text) return [];
  const out: string[] = [];
  const re = /\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?)\b/gi;
  for (const m of text.matchAll(re)) {
    const day = Number(m[1] ?? m[4]);
    const mon = MONTHS[(m[2] ?? m[3]).toLowerCase().slice(0, 3)];
    if (!(day >= 1 && day <= 31)) continue;
    let year = ref.getUTCFullYear();
    let dt = new Date(Date.UTC(year, mon, day));
    if (opts.past && dt.getTime() > ref.getTime() + 86400000) dt = new Date(Date.UTC(--year, mon, day));
    out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}
