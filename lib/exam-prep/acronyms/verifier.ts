import { callStructuredJson, getConfiguredProviders } from "@/lib/ai/router";
import type { AcronymCandidate } from "./extractor";

export function verifyGroundedAcronymPair(
  candidate: AcronymCandidate,
  documentText: string
): boolean {
  const expansion = candidate.expansion.trim();
  const acronym = candidate.acronym.trim();
  if (!expansion || !acronym) return false;
  return (
    documentText.toLowerCase().includes(expansion.toLowerCase()) &&
    documentText.includes(acronym)
  );
}

export interface FilterAndVerifyOptions {
  useAi?: boolean;
  maxPairs?: number;
  callAi?: typeof callStructuredJson;
}

const SYSTEM_PROMPT = [
  "You filter extracted acronym-expansion pairs from a study document.",
  "Select ONLY IDs of genuine domain acronyms useful for exam prep.",
  "Return JSON matching: {\"selectedIds\": string[]}.",
  "Use only IDs provided in the input list; never invent or alter entries.",
].join(" ");

export async function filterAndVerifyCandidates(
  candidates: AcronymCandidate[],
  documentText: string,
  options?: FilterAndVerifyOptions
): Promise<AcronymCandidate[]> {
  const verified = candidates.filter((c) =>
    verifyGroundedAcronymPair(c, documentText)
  );
  if (verified.length === 0) return [];

  const applyLimit = (items: AcronymCandidate[]) =>
    typeof options?.maxPairs === "number" && options.maxPairs > 0
      ? items.slice(0, options.maxPairs)
      : items;

  const providers = getConfiguredProviders();
  const hasAi = Boolean(options?.callAi) || Boolean(providers.groq || providers.gemini);
  if (!options?.useAi || !hasAi) {
    return applyLimit(verified);
  }

  try {
    const invoke = options.callAi ?? callStructuredJson;
    const payload = verified.map(({ id, acronym, expansion, sentence }) => ({
      id,
      acronym,
      expansion,
      sentence,
    }));
    const res = await invoke<{ selectedIds?: unknown }>({
      systemPrompt: SYSTEM_PROMPT,
      userPrompt: JSON.stringify(payload),
      temperature: 0,
      maxTokens: 1024,
    });

    const rawIds = res.data?.selectedIds;
    if (!Array.isArray(rawIds)) {
      return applyLimit(verified);
    }

    const validIds = new Set(
      rawIds.filter((id): id is string => typeof id === "string")
    );
    const selected = verified.filter((c) => validIds.has(c.id));
    return applyLimit(selected);
  } catch {
    return applyLimit(verified);
  }
}
