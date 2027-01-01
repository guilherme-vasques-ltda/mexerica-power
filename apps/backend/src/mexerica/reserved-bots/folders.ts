import { realpath } from 'node:fs/promises'
import { resolve, sep } from 'node:path'

import { agentConversations } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'

import { isUnprovableRoot, reservedBoundaries, reservedRootOf } from './boundary'

/**
 * Where a folder really is: symlinks resolved when it exists here, else the absolute path. The server
 * resolves what it can see; a folder on another computer is compared by its normalized path.
 */
const realFolder = async (path: string): Promise<string> => {
  const absolute = resolve(path)

  try {
    return await realpath(absolute)
  } catch {
    return absolute
  }
}

const key = (path: string) => (path.endsWith(sep) ? path : `${path}${sep}`)

/** Whether one folder is, contains or sits inside the other. */
export const foldersOverlap = (a: string, b: string): boolean =>
  key(a).startsWith(key(b)) || key(b).startsWith(key(a))

/** Every agent of one computer sees the same folders, so they count as one place. */
const computerOf = (runtimeId: string) => {
  const local = parseLocalRuntimeId(runtimeId)

  return local ? `${local.userId}/${local.deviceId}` : runtimeId
}

const sameComputer = (a: string, b: string) => computerOf(a) === computerOf(b)

type Placed = {
  sessionId: string
  workspace?: { path: string; runtimeId?: string }
}

/** The ones among `others` whose folder overlaps `mine`, on the same computer or one not known to differ. */
async function clashing(
  others: Placed[],
  mine: string,
  runtimeId: string | undefined,
): Promise<string[]> {
  const clashes: string[] = []

  for (const other of others) {
    if (!other.workspace) continue
    const there = other.workspace.runtimeId

    if (runtimeId && there && !sameComputer(runtimeId, there)) continue
    if (foldersOverlap(mine, await realFolder(other.workspace.path))) clashes.push(other.sessionId)
  }

  return clashes
}

/** The sessions whose working folder overlaps this one, other than the Bot itself and what is inside its boundary. */
export async function overlappingFolders(
  botSessionId: string,
  teamId: string,
  folder: string,
  runtimeId?: string,
): Promise<string[]> {
  const [mine, inside] = await Promise.all([
    realFolder(folder),
    reservedBoundaries(teamId).then((all) => all.get(botSessionId)),
  ])
  const others = await agentConversations()
    .find(
      { teamId, workspace: { $exists: true }, sessionId: { $ne: botSessionId } },
      { projection: { sessionId: 1, workspace: 1, parentSessionId: 1 } },
    )
    .toArray()

  return clashing(
    others.filter(
      (other) => other.parentSessionId !== botSessionId && !inside?.has(other.sessionId),
    ),
    mine,
    runtimeId,
  )
}

/** The sessions inside any reserved boundary of the team that work in a folder. */
async function reservedPlaced(teamId: string): Promise<Placed[]> {
  const boundaries = await reservedBoundaries(teamId)
  const ids = [...boundaries].flatMap(([root, inside]) => [root, ...inside])

  if (ids.length === 0) return []

  return agentConversations()
    .find(
      { teamId, sessionId: { $in: ids }, workspace: { $exists: true } },
      { projection: { sessionId: 1, workspace: 1 } },
    )
    .toArray()
}

/** Those whose working folder overlaps this one. */
const overlappingReservedFolders = async (teamId: string, folder: string, runtimeId?: string) =>
  clashing(await reservedPlaced(teamId), await realFolder(folder), runtimeId)

/** Where they work on this computer, or on one not known to differ. */
export async function reservedFoldersOn(teamId: string, runtimeId: string): Promise<string[]> {
  const placed = await reservedPlaced(teamId)

  return [
    ...new Set(
      placed.flatMap(({ workspace }) =>
        workspace && (!workspace.runtimeId || sameComputer(runtimeId, workspace.runtimeId))
          ? [workspace.path]
          : [],
      ),
    ),
  ]
}

/**
 * Whether a project's own Bot is working in its project's folder on this computer (MEP-2839). Only the
 * computer knows which folder that is, so a reserved Bot waits whatever its own is.
 */
async function projectFolderTaken(teamId: string, runtimeId: string | undefined) {
  const given = await agentConversations()
    .find({ teamId, projectFolder: { $exists: true } })
    .toArray()
  const here = given.filter(
    (bot) => !runtimeId || sameComputer(runtimeId, bot.projectFolder!.runtimeId),
  )

  if (here.length === 0) return false
  const { projectFolderInUse } = await import('../projects/agent-folder')

  return (await Promise.all(here.map((bot) => projectFolderInUse(bot)))).some(Boolean)
}

export const reservedFolderClash = () =>
  new AppError(
    409,
    'reserved_bot_folder',
    'A reserved Bot works in a folder no other Bot uses, and this folder is not separate from another one.',
  )

/**
 * Before a session is given a folder or runs in it. Inside a reserved boundary the folder must be one
 * no other session uses (same path, a folder above or below it, a link or a `..` to it); outside, it
 * must overlap none a reserved Bot works in. A boundary too deep to walk is treated as not separate.
 */
export async function assertFolderSeparate(
  sessionId: string,
  teamId: string,
  folder: string,
  runtimeId?: string,
): Promise<void> {
  const root = await reservedRootOf(sessionId)

  if (isUnprovableRoot(root)) throw reservedFolderClash()
  if (
    !root &&
    (await agentConversations().countDocuments(
      { teamId, reservedFromBots: true },
      { limit: 1 },
    )) === 0
  )
    return
  const clashes = root
    ? await overlappingFolders(root, teamId, folder, runtimeId)
    : await overlappingReservedFolders(teamId, folder, runtimeId)

  if (clashes.length > 0 || (root && (await projectFolderTaken(teamId, runtimeId))))
    throw reservedFolderClash()
}
