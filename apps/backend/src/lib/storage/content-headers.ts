// RFC 5987 / content-disposition filename encoding so non-ASCII names round
// trip to the browser/Finder without corrupting the header.
export function contentDisposition(fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const encoded = encodeURIComponent(fileName)

  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`
}

const CONTENT_TYPE = /^([\w.+-]+\/[\w.+-]+)\s*(?:;|$)/

/**
 * The type a file is served with: the one on its record, never the one its upload was sent with.
 * Clients decide by the record how to show a file, so the two have to agree. Without parameters: a
 * browser reads `image/png;x, image/svg+xml` as two headers and draws the last one.
 */
export function servedContentType(recorded: string | null): string {
  return CONTENT_TYPE.exec(recorded ?? '')?.[1] ?? 'application/octet-stream'
}
