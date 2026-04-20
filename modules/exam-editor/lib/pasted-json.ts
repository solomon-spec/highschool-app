export function extractJsonText(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Paste the returned JSON first.");
  }

  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fencedMatch ? fencedMatch[1].trim() : trimmed;
}

export function parsePastedJson(input: string): unknown {
  const jsonText = extractJsonText(input);

  try {
    return JSON.parse(jsonText);
  } catch {
    throw new Error("Could not parse the pasted JSON. Paste raw JSON or one fenced ```json block.");
  }
}
