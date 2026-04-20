export async function copyTextToClipboard(text: string): Promise<{ ok: boolean; error?: string }> {
  if (!text.trim()) {
    return {
      ok: false,
      error: "There is nothing to copy yet."
    };
  }

  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("Clipboard access is unavailable in this browser.");
    }

    await navigator.clipboard.writeText(text);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Clipboard access is unavailable in this browser."
    };
  }
}
