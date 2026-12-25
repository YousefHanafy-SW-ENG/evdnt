/**
 * Copies text. With `html`, programs such as Word and Google Docs take the formatted version, and
 * plain text fields still get `text`.
 */
export async function copyText(text: string, html?: string): Promise<void> {
  if (html && typeof ClipboardItem !== 'undefined') {
    const asBlob = (type: string, content: string) => new Blob([content], { type });
    const both = { 'text/plain': asBlob('text/plain', text), 'text/html': asBlob('text/html', html) };
    try {
      return await navigator.clipboard.write([new ClipboardItem(both)]);
    } catch {
      // Some browsers only allow plain text.
    }
  }
  await navigator.clipboard.writeText(text);
}
