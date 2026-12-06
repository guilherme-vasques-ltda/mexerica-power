/** The Composio page the browser may open; anything else is refused before it leaves the app. */
export function isComposioConnectLink(url: string): boolean {
  const parsed = URL.parse(url)

  return (
    parsed?.protocol === 'https:' &&
    parsed.hostname === 'connect.composio.dev' &&
    !parsed.username &&
    !parsed.password &&
    parsed.port === ''
  )
}

/** The names API type of a catalog connection (same space and numbering as MEP-74). */
export const catalogNameService = (toolkit: string) => `composio-${toolkit}`
