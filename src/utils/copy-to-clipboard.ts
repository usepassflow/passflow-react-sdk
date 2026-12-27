/** Resolves `true` only once the text is on the clipboard; a denied or missing clipboard is `false`. */
export const copyToClipboard = async (text: string): Promise<boolean> => {
  if (!navigator.clipboard) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
