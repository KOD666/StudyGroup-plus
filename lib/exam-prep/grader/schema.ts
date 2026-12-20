export interface ModelGradedPointOutput {
  pointId: string;
  hit: boolean;
  quote: string;
}

export interface ModelGraderPayload {
  points: ModelGradedPointOutput[];
}

export type SchemaValidationResult =
  | { valid: true; payload: ModelGraderPayload }
  | { valid: false; reason: string };

/**
 * Validates strict JSON output from the grader model.
 * Any missing point, unexpected type, or non-boolean/non-string field drops the payload.
 */
export function validateGraderOutput(
  raw: unknown,
  expectedPointIds: string[]
): SchemaValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, reason: "Top-level output must be a JSON object." };
  }

  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.points)) {
    return { valid: false, reason: "Missing 'points' array." };
  }

  const expectedSet = new Set(expectedPointIds);
  const seen = new Set<string>();
  const validated: ModelGradedPointOutput[] = [];

  for (const item of record.points) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { valid: false, reason: "Each point entry must be an object." };
    }
    const obj = item as Record<string, unknown>;
    if (typeof obj.pointId !== "string" || !expectedSet.has(obj.pointId)) {
      return { valid: false, reason: "Invalid or unknown pointId." };
    }
    if (seen.has(obj.pointId)) {
      return { valid: false, reason: `Duplicate pointId: ${obj.pointId}` };
    }
    if (typeof obj.hit !== "boolean") {
      return { valid: false, reason: `'hit' must be boolean for ${obj.pointId}` };
    }
    if (typeof obj.quote !== "string") {
      return { valid: false, reason: `'quote' must be string for ${obj.pointId}` };
    }
    seen.add(obj.pointId);
    validated.push({
      pointId: obj.pointId,
      hit: obj.hit,
      quote: obj.quote,
    });
  }

  if (seen.size !== expectedSet.size) {
    return {
      valid: false,
      reason: `Expected ${expectedSet.size} rubric points, got ${seen.size}.`,
    };
  }

  return { valid: true, payload: { points: validated } };
}
