import { createHash } from 'node:crypto'

import type { InstanceKey, InstanceRow, PluginStore } from './store'
import type { PluginManifest } from '@mexerica/plugin-sdk'

/** Who is asking, taken from the authenticated session or attested turn, never from a payload. */
export type AuthContext = { teamId: string; userId: string; botId?: string; channelId?: string }
export type Action = {
  operation: PluginManifest['permissions'][number]['operation']
  resource: string
}
export type Request = { pluginId: string; instanceId: string; action: Action }

export type Reason =
  | 'allowed'
  | 'not_declared'
  | 'server_denied'
  | 'team_not_approved'
  | 'holder_not_granted'
  | 'bot_not_granted'
  | 'channel_not_granted'
  | 'legacy_denied'
  | 'overlay_denied'
  | 'unavailable'
export type Decision = { allow: boolean; reason: Reason }

export type PolicyDeps = {
  store: PluginStore
  manifests: (pluginId: string) => PluginManifest | undefined
  /** What a team's approval is tied to. Remote plugins tie it to their reviewed destinations too. */
  fingerprint?: (teamId: string, manifest: PluginManifest) => string
  /** What the server itself lets this plugin do; false stops it for everyone. */
  serverAllows: (pluginId: string, action: Action) => boolean | Promise<boolean>
  /** The decision of the pre-platform policy for the plugins that predate it. Absent for new ones. */
  legacy?: {
    ids: ReadonlySet<string>
    decide: (pluginId: string, auth: AuthContext, action: Action) => boolean | Promise<boolean>
  }
}

const allow: Decision = { allow: true, reason: 'allowed' }
const deny = (reason: Reason): Decision => ({ allow: false, reason })

export const permissionKey = ({ operation, resource }: Action) => `${operation}:${resource}`

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, child]) => [key, canonical(child)]),
    )

  return value
}

/** Changes whenever anything the team approved changes, so an edited declaration needs a new approval. */
export const declarationFingerprint = (manifest: PluginManifest) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(manifest)))
    .digest('hex')

function declares(manifest: PluginManifest, auth: AuthContext, action: Action) {
  const needed = [...(auth.botId ? ['bot'] : []), ...(auth.channelId ? ['channel'] : [])]

  return manifest.permissions.some(
    (p) =>
      p.operation === action.operation &&
      p.resource === action.resource &&
      needed.every((kind) => (p.scopes as string[]).includes(kind)),
  )
}

const grants = (row: InstanceRow, key: string, fingerprint: string) =>
  row.desired === 'active' &&
  row.effective === 'active' &&
  row.declaration.fingerprint === fingerprint &&
  row.approved.includes(key) &&
  !row.denied.includes(key)

/** An overlay on a legacy plugin can only take away: it never grants. */
const restricts = (row: InstanceRow, key: string) =>
  row.desired !== 'active' || row.denied.includes(key)

function subjects(auth: AuthContext, { pluginId, instanceId }: Request) {
  const at = (subjectKind: InstanceKey['subjectKind'], subjectId: string): InstanceKey => ({
    teamId: auth.teamId,
    pluginId,
    instanceId,
    subjectKind,
    subjectId,
  })

  return {
    team: at('team', auth.teamId),
    holder: at('user', auth.userId),
    bot: auth.botId ? at('bot', auth.botId) : undefined,
    channel: auth.channelId ? at('channel', auth.channelId) : undefined,
  }
}

async function legacyDecision(
  deps: PolicyDeps,
  auth: AuthContext,
  req: Request,
): Promise<Decision> {
  const old = await deps.legacy!.decide(req.pluginId, auth, req.action)

  if (!old) return deny('legacy_denied')
  const key = permissionKey(req.action)

  for (const subject of Object.values(subjects(auth, req))) {
    if (!subject) continue
    const found = await deps.store.get(subject)

    if (found.found && restricts(found.row, key)) return deny('overlay_denied')
  }

  return allow
}

async function platformDecision(
  deps: PolicyDeps,
  auth: AuthContext,
  req: Request,
): Promise<Decision> {
  const manifest = deps.manifests(req.pluginId)

  if (!manifest || !declares(manifest, auth, req.action)) return deny('not_declared')
  if (!(await deps.serverAllows(req.pluginId, req.action))) return deny('server_denied')
  const key = permissionKey(req.action)
  const fingerprint = (deps.fingerprint ?? ((_, m) => declarationFingerprint(m)))(
    auth.teamId,
    manifest,
  )
  const { team, holder, bot, channel } = subjects(auth, req)
  const layers: [InstanceKey | undefined, Reason][] = [
    [team, 'team_not_approved'],
    [holder, 'holder_not_granted'],
    [bot, 'bot_not_granted'],
    [channel, 'channel_not_granted'],
  ]

  for (const [subject, reason] of layers) {
    if (!subject) continue
    const found = await deps.store.get(subject)

    if (!found.found || !grants(found.row, key, fingerprint)) return deny(reason)
  }

  return allow
}

/**
 * Effective permission: every layer must say yes and any no wins. Any failure to learn a layer is
 * a no. Identity comes only from `auth`; nothing the caller claims in the request is read.
 */
export async function decide(deps: PolicyDeps, auth: AuthContext, req: Request): Promise<Decision> {
  try {
    if (!auth.teamId || !auth.userId) return deny('unavailable')
    if (deps.legacy?.ids.has(req.pluginId)) return await legacyDecision(deps, auth, req)

    return await platformDecision(deps, auth, req)
  } catch {
    return deny('unavailable')
  }
}
