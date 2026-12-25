import { config } from '@/config'
import { brandPayload } from '@/mexerica/brand'

// What people read in Discord shows the brand name; a body that is not JSON goes as it is.
function brandJsonBody(body: string): string {
  try {
    return JSON.stringify(brandPayload(JSON.parse(body)))
  } catch {
    return body
  }
}

type DiscordApiErrorBody = { message?: string; code?: number; retry_after?: number }

export class DiscordApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | undefined,
    message: string,
  ) {
    super(`Discord API ${status}: ${message}`)
    this.name = 'DiscordApiError'
  }
}

export async function discordApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = config.discord.botToken

  if (!token) throw new Error('DISCORD_BOT_TOKEN is not configured')
  for (let attempt = 0; attempt < 3; attempt++) {
    const headers = new Headers(init.headers)

    headers.set('Authorization', `Bot ${token}`)
    const shown = typeof init.body === 'string' ? brandJsonBody(init.body) : init.body

    // A multipart upload carries its own boundary.
    if (!(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
    const response = await fetch(`${config.discord.apiBaseUrl}${path}`, {
      ...init,
      body: shown,
      headers,
    })

    if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T
    const body = (await response.json().catch(() => ({}))) as DiscordApiErrorBody

    if (response.status === 429 && attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, Math.ceil((body.retry_after ?? 1) * 1000)))
      continue
    }
    throw new DiscordApiError(response.status, body.code, body.message ?? response.statusText)
  }
  throw new Error('Discord API retry budget exhausted')
}

export type DiscordChannel = {
  id: string
  type: number
  guild_id?: string
  parent_id?: string
  name?: string
  topic?: string | null
}
export type DiscordGuild = { id: string; name: string }

export const MEXERICA_DISCORD_COMMAND = {
  name: 'mexerica',
  description: 'Manage Mexerica in this Discord channel',
  // Channel administration is enforced in the handler; members may change their own mode.
  default_member_permissions: null,
  dm_permission: false,
  options: [
    { type: 1, name: 'full-access', description: 'Use Full Access for your turns in this thread' },
    { type: 1, name: 'auto', description: 'Use Auto Mode for your turns in this thread' },
    {
      type: 1,
      name: 'enable',
      description: 'Allow linked team members to mention Mexerica in this channel',
    },
    {
      type: 1,
      name: 'disable',
      description: 'Stop Mexerica from accepting mentions in this channel',
    },
  ],
} as const

export const getDiscordChannel = (channelId: string) =>
  discordApi<DiscordChannel>(`/channels/${encodeURIComponent(channelId)}`)
export const getDiscordGuild = (guildId: string) =>
  discordApi<DiscordGuild>(`/guilds/${encodeURIComponent(guildId)}`)

export const getDiscordUser = (userId: string) =>
  discordApi<{ username: string }>(`/users/${encodeURIComponent(userId)}`)

// The pre-brand command, kept registered beside `/mexerica` so channels that
// already learned `/nuphos` keep working while the new name rolls out.
export const NUPHOS_DISCORD_COMMAND = {
  ...MEXERICA_DISCORD_COMMAND,
  name: 'nuphos',
  description: 'Manage Nuphos in this Discord channel (use /mexerica)',
}

export async function registerDiscordCommands(): Promise<void> {
  const clientId = config.discord.clientId

  if (!clientId) throw new Error('DISCORD_CLIENT_ID is not configured')
  // Bulk overwrite: registering both names. Dropping the legacy one is a
  // separate step, once every guild has reconnected on the new name.
  await discordApi(`/applications/${encodeURIComponent(clientId)}/commands`, {
    method: 'PUT',
    body: JSON.stringify([MEXERICA_DISCORD_COMMAND, NUPHOS_DISCORD_COMMAND]),
  })
}

export async function createDiscordThread(args: {
  channelId: string
  messageId: string
  name: string
}): Promise<DiscordChannel> {
  return await discordApi(`/channels/${args.channelId}/messages/${args.messageId}/threads`, {
    method: 'POST',
    body: JSON.stringify({ name: args.name.slice(0, 100), auto_archive_duration: 1440 }),
  })
}

export async function sendDiscordMessage(channelId: string, content: string): Promise<void> {
  const chunks = splitDiscordText(content)

  for (const chunk of chunks) {
    await discordApi(`/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content: chunk, allowed_mentions: { parse: [] } }),
    })
  }
}

export async function sendDiscordApproval(args: {
  channelId: string
  content: string
  decisionId: string
}): Promise<void> {
  await discordApi(`/channels/${args.channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      content: args.content.slice(0, 2000),
      allowed_mentions: { parse: [] },
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 3,
              label: 'Allow once',
              custom_id: `nuphos:tool:approve:${args.decisionId}`,
            },
            {
              type: 2,
              style: 4,
              label: 'Reject',
              custom_id: `nuphos:tool:reject:${args.decisionId}`,
            },
          ],
        },
      ],
    }),
  })
}

export function splitDiscordText(text: string): string[] {
  const input = text.trim()

  if (!input) return []
  const chunks: string[] = []
  let rest = input
  let activeFence: string | null = null

  while (rest) {
    const prefix = activeFence ? `${activeFence}\n` : ''
    const total = prefix.length + rest.length
    let cut = rest.length

    if (total > 2000 || (total + 4 > 2000 && discordFenceState(rest, activeFence))) {
      // 4 characters stay free for the closing fence.
      cut = 2000 - 4 - prefix.length
      const window = rest.slice(0, cut)
      const newline = window.lastIndexOf('\n')
      const boundary = newline > 0 ? newline : window.lastIndexOf(' ')

      if (boundary > 0) {
        cut = boundary + 1
      } else if (rest[cut] === '`') {
        let runStart = cut

        while (runStart > 0 && rest[runStart - 1] === '`') runStart -= 1
        if (runStart > 0) cut = runStart
      }
    }
    const raw = rest.slice(0, cut)
    const nextFence = discordFenceState(raw, activeFence)
    const suffix = nextFence ? '\n```' : ''

    chunks.push(`${prefix}${raw}${suffix}`)
    rest = rest.slice(cut)
    activeFence = nextFence
  }

  return chunks
}

// Discord opens or closes a block at any ``` in the text. The fence to reopen keeps only a
// language name, since anything else after the marker is part of the code.
function discordFenceState(text: string, initial: string | null): string | null {
  let active = initial

  for (const match of text.matchAll(/`{3,}([\w+.#-]{1,20}(?=\n))?/g)) {
    active = active ? null : `\`\`\`${match[1] ?? ''}`
  }

  return active
}

// Interaction tokens authorize only their own response. Never log them or send
// the bot token to these webhook endpoints.
async function interactionRequest(path: string, method: string, body: unknown): Promise<void> {
  const response = await fetch(`${config.discord.apiBaseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(brandPayload(body)),
    signal: AbortSignal.timeout(10_000),
  })

  if (!response.ok)
    throw new Error(`Discord interaction response failed (${String(response.status)})`)
}

export const acknowledgeDiscordInteraction = (id: string, token: string) =>
  interactionRequest(
    `/interactions/${encodeURIComponent(id)}/${encodeURIComponent(token)}/callback`,
    'POST',
    {
      type: 5,
      data: { flags: 64 },
    },
  )

export const editDiscordInteractionResponse = (
  applicationId: string,
  token: string,
  data: unknown,
) =>
  interactionRequest(
    `/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(token)}/messages/@original`,
    'PATCH',
    data,
  )
