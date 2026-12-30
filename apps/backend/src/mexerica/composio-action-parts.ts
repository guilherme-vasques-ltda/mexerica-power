// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { credentialSource, getConversationBySessionId } from '@/lib/agent/db'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { isTokenRevoked } from '@/lib/internal-token/revocation'

import { packGateAtCall } from './bot-packs/call-guard'
import { assertPackageRoutineCaller } from './bot-packages/routine-connections'
import { pluginsBrandText } from './brand'
import { ownedComposioConnection } from './composio-connections'
import { currentMembership } from './composio-departure-marks'
import { catalogOutcomeUnknown } from './composio-diagnostics'
import { movedBindingKind } from './composio-figma-live'
import { liveCatalogRow } from './composio-google-live'
import { TEAM_CATALOG_SERVICES } from './composio-google-toolkits'
import { redactPersonalKeyError } from './composio-personal-key'
import { leavingAmong, listedTeamConnection, teamRowUsable } from './composio-team-connections'
import { mailDispatchError } from './mail-sanitize'

import type { ComposioConnection, Request } from './composio-connections'
import type { ClassifiedAction, ConnectionEffect } from './connection-policy'
import type { ProvenanceClaims } from './connector-provenance'

export type CatalogBot = {
  teamId: string
  ownerUserId: string
  botId: string
  /** Verified conversation JWT claims for deterministic provenance enforcement (MEP-900). */
  claims?: ProvenanceClaims
  routineConnections?: readonly string[]
  /** Asked again right before a call is sent: the token and membership still hold. */
  stillAllowed: () => Promise<boolean>
  /** Which connections the Bot's packs let this turn reach, read at each use (MEP-1597). */
  packGate?: () => Promise<(connectionId: string) => boolean>
}

export const routineAllowsConnection = (
  bot: Pick<CatalogBot, 'routineConnections'>,
  toolkit: string,
) => !bot.routineConnections || bot.routineConnections.includes(toolkit)

export async function resolveVisibleConnection(
  teamId: string,
  userId: string,
  owns: (row: ComposioConnection) => boolean,
  id: string,
) {
  const own = await liveCatalogRow(await ownedComposioConnection(teamId, userId, id))

  if (own) return owns(own) ? own : null

  return listedTeamConnection(teamId, userId, id)
}

/** Refuses a connection that is off, or on request and not loaded in this chat. */
export async function assertPackOpen(bot: CatalogBot, connection: Pick<ComposioConnection, '_id'>) {
  const allowed = await bot.packGate?.()

  if (allowed && !allowed(connection._id.toHexString()))
    throw new AppError(
      403,
      'connection_policy_denied',
      'This connection is not available in this conversation right now',
    )
}

export async function fetchCatalogTool(request: Request, slug: string): Promise<CatalogTool> {
  const parsed = toolSchema.safeParse(
    await request<unknown>('GET', `/tools/${encodeURIComponent(slug)}`),
  )

  if (!parsed.success || parsed.data.slug !== slug) {
    throw new AppError(502, 'composio_request_failed', 'Composio returned an invalid action')
  }

  return parsed.data
}

export function handleCatalogDispatchError(
  error: unknown,
  classified: ClassifiedAction,
  connection: ComposioConnection,
  slug: string,
): never {
  if (!classified.effects?.every((effect) => effect === 'read')) throw catalogOutcomeUnknown(error)
  if (connection.genericKey) throw redactPersonalKeyError(error)
  throw mailDispatchError({ channel: 'catalog', toolkit: connection.toolkit, action: slug }, error)
}

export { catalogConnectionKey } from './connection-policy'

export const MAX_RESULT_CHARS = 200_000

export const toolSchema = z.object({
  slug: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  version: z.string().optional(),
  toolkit: z.object({ slug: z.string() }),
  tags: z.array(z.string()).optional(),
  no_auth: z.boolean().optional(),
  input_parameters: z.record(z.string(), z.unknown()).optional(),
})
export type CatalogTool = z.infer<typeof toolSchema>

export const actionSlug = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Z0-9_]+$/u)

const HINTS: Record<string, ConnectionEffect> = {
  createHint: 'create',
  updateHint: 'edit',
  destructiveHint: 'delete',
}

/** The effects Composio's own hints give an action; null when it publishes none or they disagree. */
export function classifyTool(tags: readonly string[] | undefined): ConnectionEffect[] | null {
  const set = new Set(tags ?? [])
  const writes = [
    ...new Set(Object.entries(HINTS).flatMap(([hint, effect]) => (set.has(hint) ? [effect] : []))),
  ]

  if (set.has('readOnlyHint')) return writes.length ? null : ['read']

  return writes.length ? writes : null
}

/**
 * The conversation token behind this call: valid, not revoked, unlimited, and spoken by
 * the conversation's owner. Only then may their own catalog connections be reached.
 */
export async function resolveCatalogBot(authorization: string, path?: string): Promise<CatalogBot> {
  const claims = authorization.startsWith('Bearer ')
    ? verifyPreviewMcpToken(authorization.slice('Bearer '.length), path)
    : null

  if (!claims || (await isTokenRevoked(claims))) {
    throw new AppError(403, 'forbidden', 'Only an agent conversation can run catalog actions')
  }
  if (claims.lim) {
    throw new AppError(403, 'forbidden', 'This token is limited to other credentials')
  }
  if (claims.hum && claims.sub !== claims.own) {
    throw new AppError(
      403,
      'personal_credential_owner_only',
      'Catalog connections are only available in conversations their owner runs',
    )
  }
  const conversation = await getConversationBySessionId(claims.sid)
  const source = conversation && (await credentialSource(conversation))

  if (
    conversation?.userId !== claims.own ||
    conversation.teamId !== claims.tid ||
    !(await getTeamMembership(claims.own, claims.tid))
  ) {
    throw new AppError(
      403,
      'personal_credential_owner_only',
      'Catalog connections are only available in conversations their owner runs',
    )
  }
  const checkScope = (current: Awaited<ReturnType<typeof getConversationBySessionId>>) => {
    const active = current?.claudeCodePreviewContext

    assertPackageRoutineCaller(
      claims,
      active?.activePackageConnections
        ? { connections: active.activePackageConnections, turnKey: active.activeTurnKey }
        : undefined,
    )

    return true
  }

  checkScope(conversation)

  return {
    teamId: claims.tid,
    ownerUserId: claims.own,
    botId: source?.sessionId ?? claims.sid,
    claims,
    ...(claims.routineConnections ? { routineConnections: claims.routineConnections } : {}),
    packGate: async () => {
      const allowed = await packGateAtCall(claims.sid, claims.tid, claims.tky)

      return (id) => allowed('plugin', id)
    },
    stillAllowed: async () =>
      claims.exp * 1000 > Date.now() &&
      !(await isTokenRevoked(claims, true)) &&
      checkScope(await getConversationBySessionId(claims.sid)) &&
      Boolean(await getTeamMembership(claims.own, claims.tid)),
  }
}

export function boundedResult(result: { successful?: boolean; data?: unknown; error?: unknown }) {
  const text = JSON.stringify(result.data ?? null)
  const error =
    typeof result.error === 'string' ? pluginsBrandText(result.error).slice(0, 2000) : null

  if (text.length <= MAX_RESULT_CHARS) {
    return {
      successful: result.successful === true,
      error,
      data: result.data ?? null,
      truncated: false,
    }
  }

  return {
    successful: result.successful === true,
    error,
    data: null,
    truncated: true,
    dataText: text.slice(0, MAX_RESULT_CHARS),
  }
}

/**
 * A moved binding row (Figma, Trello) runs for a bot only while its conversation still picks
 * that binding (or every credential), read on every call: what the owner takes off on the older
 * screen is out.
 */
async function botPicksBinding(bot: CatalogBot, row: Pick<ComposioConnection, 'migratedFrom'>) {
  const kind = movedBindingKind(row)

  if (!kind) return true
  const migratedId = row.migratedFrom?.id.toHexString()

  if (!migratedId) return true
  const access = (await getConversationBySessionId(bot.botId))?.credentialAccess

  return (
    access?.allCredentials === true ||
    (access?.[TEAM_CATALOG_SERVICES[kind].picks] ?? []).includes(migratedId)
  )
}

/**
 * Read after the action's record is saved, before the connection and the permission are
 * read. Checks that the token, the membership and the connection's own entry in the team
 * still hold, so a change made meanwhile wins. A connection of an entry that ended is
 * refused even before a departure or the sweep removes it. With `membershipOnly`, it runs
 * after the permission, right before the connection's own last read (assertCurrentConnection).
 */
export async function recheck(
  bot: CatalogBot,
  connection: Pick<ComposioConnection, 'membership' | 'migratedFrom'> & {
    space?: 'personal' | 'team'
  },
  membershipOnly = false,
) {
  if (
    (!membershipOnly && !(await bot.stillAllowed())) ||
    !(await botPicksBinding(bot, connection)) ||
    // A team connection's entry is its administrator's: the bot's owner must still be listed.
    !(connection.space === 'team'
      ? await teamRowUsable(bot.teamId, bot.ownerUserId, connection)
      : (await currentMembership(bot.teamId, bot.ownerUserId))(connection) &&
        // An account whose deletion is asked for runs nothing, even before its first pass ends.
        !(await leavingAmong([bot.ownerUserId])).size)
  ) {
    throw new AppError(403, 'forbidden', 'This conversation can no longer run catalog actions')
  }
}
