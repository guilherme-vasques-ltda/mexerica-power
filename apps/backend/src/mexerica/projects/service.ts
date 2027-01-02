// What the routes do with projects (MEP-500), kept apart from Hono so it is tested without HTTP.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { canCreateProject, canEditProject, canSeeProject } from './access'
import { finishDeletion } from './deletion'
import { keepRules, ruleState } from './rule-validity'
import { folderFor, homeFolder, keptRepos } from './schema'

import { joinedTalk, openedTalk } from './talk/joined'
import type { ProjectDeletions } from './deletion'
import type { CreateProject, ProjectDoc, UpdateProject } from './schema'
import type { ProjectStore } from './store'
import type { NuphosTeamRole } from '@/lib/identity/types'

export type ProjectActor = {
  teamId: string
  userId: string
  role: NuphosTeamRole
  /** The person signed in to an app, never a token an agent may hold. */
  signedIn?: boolean
}

export type ProjectDeps = {
  store: ProjectStore
  /** The ids of the team's current members. */
  memberIds: (teamId: string) => Promise<string[]>
  now: () => Date
  /** Drops the layouts of people who no longer see a changed project (MEP-625). */
  keepAreaOfViewers?: (project: ProjectDoc) => Promise<void>
  /** Drops a deleted project's notebook (MEP-501). */
  removeNotes?: (teamId: string, projectId: string) => Promise<void>
  /** A renamed project's Bot takes the new name (MEP-1974). */
  renameBot?: (project: ProjectDoc, before: string) => Promise<void>
  /** A deleted project lets its Bot go, archived (MEP-1974). */
  releaseBot?: (teamId: string, projectId: string, userId: string) => Promise<void>
  /** What was asked to go and is not all gone yet (MEP-1974). */
  deletions?: ProjectDeletions
  /** A change to instructions or repositories marks the project's Wiki due (MEP-2771). */
  wikiDue?: (teamId: string, projectId: string) => Promise<void>
}

export function serializeProject(doc: ProjectDoc, actor: ProjectActor, now = new Date()) {
  return {
    id: doc._id,
    name: doc.name,
    ...(doc.category !== undefined ? { category: doc.category } : {}),
    folder: homeFolder(doc.folder),
    ...(doc.driveFolder !== undefined ? { driveFolder: doc.driveFolder } : {}),
    ...(actor.signedIn && doc.personalDriveFolder?.ownerId === actor.userId
      ? { personalDriveFolder: doc.personalDriveFolder.path }
      : {}),
    repos: doc.repos.map((repo) => ({ ...repo, useWithBots: repo.useWithBots !== false })),
    instructions: doc.instructions,
    // Its maker's alone, drafts too, whoever else sees the project (MEP-1974).
    ...(doc.createdBy === actor.userId
      ? {
          rules: (doc.rules ?? []).map(({ id, text, active, expiry }) => ({
            id,
            text,
            active,
            ...(expiry ? { expiry, state: ruleState({ id, text, active, expiry }, now) } : {}),
          })),
        }
      : {}),
    visibility: doc.visibility,
    memberIds: doc.visibility === 'members' ? doc.memberIds : [],
    createdBy: doc.createdBy,
    canEdit: canEditProject(doc, actor.userId, actor.role),
    revision: doc.revision,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  }
}

const notFound = () => new AppError(404, 'project_not_found', 'Project not found')

async function checkedMembers(deps: ProjectDeps, teamId: string, ids: string[]) {
  const unique = [...new Set(ids)]

  if (unique.length === 0) return unique
  const team = new Set(await deps.memberIds(teamId))

  if (unique.some((id) => !team.has(id)))
    throw new AppError(400, 'project_member_unknown', 'Everyone listed must be in the team')

  return unique
}

export async function listProjects(deps: ProjectDeps, actor: ProjectActor) {
  const docs = await deps.store.list(actor.teamId)

  return docs
    .filter((doc) => canSeeProject(doc, actor.userId))
    .map((doc) => serializeProject(doc, actor, deps.now()))
}

export async function readProject(deps: ProjectDeps, actor: ProjectActor, id: string) {
  const doc = await deps.store.get(actor.teamId, id)

  if (!doc || !canSeeProject(doc, actor.userId)) throw notFound()

  return doc
}

export async function createProject(
  deps: ProjectDeps,
  actor: ProjectActor,
  input: CreateProject,
  selected?: { id: string; receipt: string; session: import('mongodb').ClientSession },
) {
  if (!canCreateProject(actor.role))
    throw new AppError(403, 'forbidden', 'Viewers cannot create projects')
  const memberIds =
    input.visibility === 'members' ? await checkedMembers(deps, actor.teamId, input.memberIds) : []
  const base = folderFor(input.name)
  const now = deps.now()
  // Every name with no Latin letter gives the same folder, so past the numbers one is made up.
  const folders = [
    base,
    ...Array.from({ length: 19 }, (_, n) => `${base}-${String(n + 2)}`),
    `${base}-${randomUUID().slice(0, 8)}`,
  ]

  for (const folder of folders) {
    const doc: ProjectDoc = {
      _id: selected?.id ?? randomUUID(),
      teamId: actor.teamId,
      name: input.name,
      ...(input.category !== undefined ? { category: input.category } : {}),
      folder,
      ...(input.driveFolder !== undefined ? { driveFolder: input.driveFolder } : {}),
      repos: keptRepos(input.repos),
      instructions: input.instructions,
      visibility: input.visibility,
      memberIds,
      createdBy: actor.userId,
      revision: 1,
      ...(selected && { selectionReceipt: selected.receipt }),
      createdAt: now,
      updatedAt: now,
    }

    if (await deps.store.insert(doc, selected?.session)) return doc
  }
  throw new AppError(409, 'project_folder_taken', 'Too many projects share this name')
}

export async function updateProject(
  deps: ProjectDeps,
  actor: ProjectActor,
  id: string,
  input: UpdateProject,
) {
  const current = await readProject(deps, actor, id)

  if (!canEditProject(current, actor.userId, actor.role))
    throw new AppError(403, 'forbidden', 'Only its maker or an administrator changes a project')
  if (input.rules && current.createdBy !== actor.userId)
    throw new AppError(403, 'forbidden', 'Only its maker changes a project’s rules')
  const { expectedRevision, memberIds, repos, rules, ...rest } = input
  const visibility = rest.visibility ?? current.visibility
  const members =
    visibility === 'members'
      ? await checkedMembers(deps, actor.teamId, memberIds ?? current.memberIds)
      : []
  const nextRepos = repos ? keptRepos(repos, current.repos) : undefined
  const wikiChanged =
    (rest.instructions !== undefined && rest.instructions !== current.instructions) ||
    (nextRepos !== undefined && JSON.stringify(nextRepos) !== JSON.stringify(current.repos))
  const nextRules = rules ? keepRules(rules, current) : undefined
  const instructed = rest.instructions !== undefined && rest.instructions !== current.instructions
  const ruled =
    nextRules !== undefined && JSON.stringify(nextRules) !== JSON.stringify(current.rules ?? [])
  const what = instructed ? ('instructions' as const) : ('rules' as const)
  const talkJoined = joinedTalk(current, visibility, members, deps.now())
  const talkOpenedAt = openedTalk(current, visibility, deps.now())
  const saved = await deps.store.update(
    actor.teamId,
    id,
    expectedRevision,
    {
      ...rest,
      ...(nextRules ? { rules: nextRules } : {}),
      ...(instructed || ruled
        ? { guidanceChanged: { userId: actor.userId, at: deps.now(), what } }
        : {}),
      ...(talkJoined ? { talkJoined } : {}),
      ...(talkOpenedAt ? { talkOpenedAt } : {}),
      ...(nextRepos ? { repos: nextRepos } : {}),
      memberIds: members,
    },
    deps.now(),
  )

  if (!saved)
    throw new AppError(409, 'project_changed', 'The project changed elsewhere; refresh and retry')
  await deps.keepAreaOfViewers?.(saved)
  await deps.renameBot?.(saved, current.name)
  if (wikiChanged) await deps.wikiDue?.(actor.teamId, id)

  return saved
}

export async function deleteProject(deps: ProjectDeps, actor: ProjectActor, id: string) {
  const { teamId, userId } = actor
  const halfway = await deps.deletions?.find(teamId, id)

  // Whoever deleted it asks again after a failure: the project is gone, the rest may not be.
  if (halfway?.userId === userId && !(await deps.store.get(teamId, id)))
    return finishDeletion(deps, halfway)
  const current = await readProject(deps, actor, id)

  if (!canEditProject(current, actor.userId, actor.role))
    throw new AppError(403, 'forbidden', 'Only its maker or an administrator deletes a project')
  const deletion = { _id: id, teamId, userId, at: deps.now() }

  await deps.deletions?.begin(deletion)
  try {
    await finishDeletion(deps, deletion)
  } catch (error) {
    // Written down and already gone from the person's list, it is finished by the sweep.
    if (!deps.deletions || (await deps.store.get(teamId, id))) throw error
    logError('mexerica.projects.deletion_failed', error, { team_id: teamId })
  }
}
