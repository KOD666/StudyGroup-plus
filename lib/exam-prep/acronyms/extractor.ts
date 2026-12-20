export interface AcronymCandidate {
  id: string;
  acronym: string;
  expansion: string;
  sentence: string;
  page: number | null;
}

const CONNECTORS = new Set([
  "of", "and", "as", "a", "an", "for", "the", "in", "to", "on", "at", "by", "with", "or",
]);

interface WordToken {
  clean: string;
  isConnector: boolean;
  caps: string;
}

function isValidAcronym(acr: string): boolean {
  if (!/^[A-Z][A-Za-z0-9]{1,11}$/.test(acr)) return false;
  return (acr.match(/[A-Z0-9]/g) ?? []).length >= 2;
}

function tokenizeExpansion(words: string[]): WordToken[] | null {
  const tokens: WordToken[] = [];
  for (const w of words) {
    for (const part of w.split(/[-/]+/)) {
      const clean = part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
      if (!clean) return null;
      tokens.push({
        clean,
        isConnector: CONNECTORS.has(clean.toLowerCase()),
        caps: (clean.match(/[A-Z0-9]/g) ?? []).join(""),
      });
    }
  }
  return tokens.length > 0 ? tokens : null;
}

function matchesWords(
  words: string[],
  acr: string,
  requireCapitalized: boolean
): boolean {
  const tokens = tokenizeExpansion(words);
  if (!tokens || tokens[0]?.isConnector || tokens[tokens.length - 1]?.isConnector) {
    return false;
  }
  const sig = tokens.filter((t) => !t.isConnector);
  if (sig.length === 0) return false;
  if (requireCapitalized && !sig.some((t) => /^[A-Z]/.test(t.clean))) {
    return false;
  }

  const target = acr.toUpperCase();
  const walk = (ti: number, ai: number): boolean => {
    if (ti === tokens.length) return ai === target.length;
    const tok = tokens[ti]!;
    const first = tok.clean[0]!.toUpperCase();
    if (tok.isConnector) {
      return (
        (ai < target.length && first === target[ai] && walk(ti + 1, ai + 1)) ||
        walk(ti + 1, ai)
      );
    }
    if (ai >= target.length || first !== target[ai]) return false;
    if (walk(ti + 1, ai + 1)) return true;
    if (tok.caps.length > 1 && target.startsWith(tok.caps.toUpperCase(), ai)) {
      return walk(ti + 1, ai + tok.caps.length);
    }
    return false;
  };
  return walk(0, 0);
}

export function extractAcronymCandidates(
  text: string,
  page: number | null = null
): AcronymCandidate[] {
  const results: AcronymCandidate[] = [];
  const seen = new Set<string>();
  const add = (acronym: string, rawWords: string[], sentence: string) => {
    const expansion = rawWords.map((w) => w.replace(/^[,;:]+|[,;:]+$/g, "")).join(" ").trim();
    if (!expansion) return;
    const key = `${acronym.toUpperCase()}::${expansion.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ id: `acr-${results.length + 1}`, acronym, expansion, sentence, page });
  };

  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const defRe = /\b([A-Z][A-Za-z0-9]{1,11})\s*(?:[-–—:]|[Ss]tands\s+[Ff]or)\s+([^,.;!?()\n]{3,140})/g;

  for (const sentence of sentences) {
    for (const m of sentence.matchAll(/\(([A-Z][A-Za-z0-9]{1,11})\)/g)) {
      const acr = m[1]!;
      if (!isValidAcronym(acr)) continue;
      const before = sentence.slice(0, m.index).split(/[,;:()]/).pop() ?? "";
      const words = before.trim().split(/\s+/).filter(Boolean).slice(-12);
      for (let i = words.length - 1; i >= 0; i--) {
        const slice = words.slice(i);
        if (matchesWords(slice, acr, true)) {
          add(acr, slice, sentence);
          break;
        }
      }
    }

    for (const m of sentence.matchAll(/\b([A-Z][A-Za-z0-9]{1,11})\s*\(([^()]{3,120})\)/g)) {
      const acr = m[1]!;
      if (!isValidAcronym(acr)) continue;
      const words = m[2]!.trim().split(/\s+/).filter(Boolean);
      if (matchesWords(words, acr, false)) add(acr, words, sentence);
    }

    for (const m of sentence.matchAll(defRe)) {
      const acr = m[1]!;
      if (!isValidAcronym(acr)) continue;
      const words = m[2]!.trim().split(/\s+/).filter(Boolean).slice(0, 12);
      for (let end = 1; end <= words.length; end++) {
        const slice = words.slice(0, end);
        if (matchesWords(slice, acr, false)) {
          add(acr, slice, sentence);
          break;
        }
      }
    }
  }
  return results;
}
