/** Small fuzzy-matching helpers for names (owner / dealer / client checks). */

const HONORIFICS = /\b(mr|mrs|ms|miss|sahib|sahab|sb|saab|bhai|janab|jnab|haji|dr|chaudhry|ch|malik|mian|syed|sheikh|rana|begum|bibi|sir|madam)\b\.?/g;

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(HONORIFICS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = tmp;
    }
  }
  return prev[b.length];
}

/** 0..1 similarity, tolerant to honorifics, token order, minor spelling (Zubair / Zubeir). */
export function nameSimilarity(a?: string | null, b?: string | null): number {
  if (!a || !b) return 0;
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = na.split(' ');
  const tb = nb.split(' ');
  // token-level best matches
  let score = 0;
  for (const x of ta) {
    let best = 0;
    for (const y of tb) {
      const d = levenshtein(x, y);
      best = Math.max(best, 1 - d / Math.max(x.length, y.length));
    }
    score += best;
  }
  const tokenScore = score / Math.max(ta.length, tb.length);
  const whole = 1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
  return Math.max(tokenScore, whole);
}

export function textSimilarity(a: string, b: string): number {
  const x = a.toLowerCase().replace(/\s+/g, ' ').trim();
  const y = b.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!x || !y) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}
