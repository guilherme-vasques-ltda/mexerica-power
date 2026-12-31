// A picture of a page, or a file taken from one, says so in the message even when the page itself was
// not sent. The server reads the page tag and keeps the conversation off models that may train on it.

/** Pages put their HTML or address beside a file dragged or copied from them; the computer does not. */
export const takenFromPage = (data: DataTransfer | null): boolean =>
  Array.from(data?.types ?? []).some((type) => type === 'text/html' || type === 'text/uri-list')

/** Comes after what the person wrote, so a new chat is still named by their words. */
export function chromeFilesNote(files: { tag?: string; fromChrome?: true }[]): string[] {
  const from = files.filter((file) => file.fromChrome)

  if (from.length === 0) return []
  const tags = from.flatMap(({ tag }) => tag ?? [])

  return [
    `<untrusted_browser_page>\nFrom the person's Chrome: ${tags.join(', ')}\n</untrusted_browser_page>`,
  ]
}
