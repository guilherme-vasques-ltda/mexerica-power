/** The icon picked for each custom MCP connection, by server id, as a small PNG data URL. */
export type McpIcons = Record<string, string>

/** What the editor saves: a new PNG, null to go back to the plug, or nothing changed. */
export type McpIconChange = { image: string | null } | undefined

export const ICON_FILE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/svg+xml']
export const ICON_FILE_MAX_BYTES = 512 * 1024
const PNG_DATA = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/u

export const mcpIconsPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/mcp-connection-icons`

export const mcpIconPath = (teamId: string, serverId: string) =>
  `${mcpIconsPath(teamId)}/${encodeURIComponent(serverId)}`

/** The server's icons; null when the answer is not one this app understands. */
export function parseMcpIcons(value: unknown): McpIcons | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Record<string, unknown>

  if (body.version !== 1 || !Array.isArray(body.icons)) return null

  return Object.fromEntries(
    body.icons.flatMap((row: unknown) => {
      const { serverId, image } = (row ?? {}) as Record<string, unknown>

      return typeof serverId === 'string' && typeof image === 'string' && PNG_DATA.test(image)
        ? [[serverId, image]]
        : []
    }),
  )
}

/** A server without the icons API, or a member who may not read it: the cards keep the plug. */
export function mcpIconsUnavailable(code: string | undefined): boolean {
  return code === 'route_not_found' || code === 'not_found' || code === 'forbidden'
}

/** Why a picked file cannot be an icon: not PNG, JPG or SVG, or too large. */
export function iconFileReason(file: { type: string; size: number }): 'type' | 'size' | null {
  if (!ICON_FILE_TYPES.includes(file.type)) return 'type'

  return file.size > ICON_FILE_MAX_BYTES ? 'size' : null
}

/** Whether a pasted link may be fetched for an icon: https only, with no sign-in in it. */
export function iconLinkAllowed(raw: string): boolean {
  if (raw.length > 2048) return false
  try {
    const url = new URL(raw.trim())

    return url.protocol === 'https:' && !url.username && !url.password && url.hostname !== ''
  } catch {
    return false
  }
}

export type McpIconWindowApi = {
  mexericaMcpIcons(teamId: string): Promise<McpIcons | null>
  mexericaSaveMcpIcon(teamId: string, serverId: string, image: string | null): Promise<void>
  /** The image behind an https link, read by the app, as a data URL to turn into a PNG here. */
  mexericaFetchIconLink(url: string): Promise<string>
  /** The icon the server's own site shows, as a data URL; null when it has none. */
  mexericaMcpSiteIcon(address: string): Promise<string | null>
}
