/**
 * The person's Otto accounts (MEP-1289), as the server lists them under `/teams/:teamId/otto`.
 * The Otto key goes to the server once, when the person pastes it, and never comes back: the app
 * only sees the account, its linked networks and which Bots may use it.
 */
import { oneOf, record, strings, text, textOrNull } from './json-shape.ts'
import { officialMcpMissing } from './official-mcp.ts'

export const OTTO_NETWORKS = ['x', 'linkedin', 'threads'] as const
export type OttoNetworkId = (typeof OTTO_NETWORKS)[number]

export type OttoNetwork = {
  network: OttoNetworkId
  status: 'active' | 'expired' | 'missing'
  name: string | null
  handle: string | null
}

export type OttoAccount = {
  id: string
  name: string
  status: 'active' | 'reconnect'
  accountName: string | null
  accountEmail: string | null
  networks: OttoNetwork[]
  pages: { id: string; name: string }[]
  canPublish: boolean
  botIds: string[]
  /** Whether Bots made later get in; absent on a server that does not keep it. */
  newBots?: boolean
  createdAt: string
}

export type OttoState = {
  available: boolean
  /** The server takes which Bots use a new account with the key. */
  botAccess?: true
  maxAccounts: number
  accounts: OttoAccount[]
}

export type OttoScheduledPost = {
  postId: string
  accountId: string
  accountName: string
  network: string | null
  text: string
  scheduledAt: string
  ottoUrl: string | null
}

/** Otto's site, where the person creates the key (Settings → MCP). */
export const OTTO_KEY_PAGE = 'https://otto.doti.gg/'

export const ottoMissing = officialMcpMissing

function parseNetwork(value: unknown): OttoNetwork | null {
  const row = record(value)

  if (
    !row ||
    !oneOf(row.network, OTTO_NETWORKS) ||
    !oneOf(row.status, ['active', 'expired', 'missing'] as const) ||
    !textOrNull(row.name) ||
    !textOrNull(row.handle)
  ) {
    return null
  }

  return { network: row.network, status: row.status, name: row.name, handle: row.handle }
}

export function parseOttoAccount(value: unknown): OttoAccount | null {
  const row = record(value)
  const botIds = strings(row?.botIds)

  if (
    !row ||
    !text(row.id) ||
    !text(row.name) ||
    !oneOf(row.status, ['active', 'reconnect'] as const) ||
    !textOrNull(row.accountName) ||
    !textOrNull(row.accountEmail) ||
    !Array.isArray(row.networks) ||
    !Array.isArray(row.pages) ||
    typeof row.canPublish !== 'boolean' ||
    !botIds ||
    !text(row.createdAt)
  ) {
    return null
  }
  const networks = row.networks.map(parseNetwork)
  const pages = row.pages.map(record)

  if (
    networks.includes(null) ||
    pages.some((page) => !page || !text(page.id) || !text(page.name))
  ) {
    return null
  }

  return {
    id: row.id,
    name: row.name,
    status: row.status,
    accountName: row.accountName,
    accountEmail: row.accountEmail,
    networks: networks as OttoNetwork[],
    pages: pages.map((page) => ({ id: String(page!.id), name: String(page!.name) })),
    canPublish: row.canPublish,
    botIds,
    ...(typeof row.newBots === 'boolean' ? { newBots: row.newBots } : {}),
    createdAt: row.createdAt,
  }
}

export function parseOttoState(value: unknown): OttoState | null {
  const row = record(value)

  if (row?.version !== 1 || typeof row.available !== 'boolean' || !Array.isArray(row.accounts)) {
    return null
  }
  const accounts = row.accounts.map(parseOttoAccount)

  if (accounts.includes(null)) return null

  return {
    available: row.available,
    ...(row.botAccess === true ? { botAccess: true as const } : {}),
    maxAccounts: typeof row.maxAccounts === 'number' ? row.maxAccounts : 10,
    accounts: accounts as OttoAccount[],
  }
}

/** The scheduled posts of every account, flattened for the Calendar; broken rows are skipped. */
export function parseOttoScheduled(value: unknown): OttoScheduledPost[] | null {
  const row = record(value)

  if (!row || !Array.isArray(row.accounts)) return null

  return row.accounts.flatMap((raw) => {
    const account = record(raw)

    if (
      !account ||
      !text(account.accountId) ||
      !text(account.name) ||
      !Array.isArray(account.posts)
    ) {
      return []
    }

    return account.posts.flatMap((rawPost) => {
      const post = record(rawPost)
      const items = strings(post?.items)

      if (!post || !text(post.postId) || !text(post.scheduledAt) || !items) return []

      return [
        {
          postId: post.postId,
          accountId: account.accountId as string,
          accountName: account.name as string,
          network: text(post.network) ? post.network : null,
          text: items.join('\n\n'),
          scheduledAt: post.scheduledAt,
          ottoUrl:
            text(post.ottoUrl) && post.ottoUrl.startsWith('https://otto.doti.gg/')
              ? post.ottoUrl
              : null,
        },
      ]
    })
  })
}
