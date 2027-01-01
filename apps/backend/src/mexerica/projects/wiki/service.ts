// Reading a project Wiki and changing its automatic update settings.
import { AppError } from '@/lib/errors'
import { answersWithoutTools } from '@/mexerica/own-ai-answer'

import { markWikiDue } from './mark'
import { wikiView } from './present'
import { projectFor, stillThere, wikiProjectNotFound, wikiServiceDeps } from './service-access'
import { ensureWiki, getWiki, projectWikis, wikiVersionHeads } from './store'

import type { ProjectActor } from '../service'
import type { WikiSettings } from './inputs'
import type { WikiAuto } from './schema'
import type { WikiServiceDeps } from './service-access'

async function checkOwnRuntime(actor: ProjectActor, runtimeId: string, deps: WikiServiceDeps) {
  const found = (await deps.runtimes(actor.teamId, actor.userId)).find(
    ({ id, local }) => id === runtimeId && local.ownerUserId === actor.userId && !local.shared,
  )

  if (!found || !answersWithoutTools(found.provider))
    throw new AppError(400, 'project_wiki_runtime_unavailable', 'This AI is not available to you')
}

export async function getWikiPage(
  actor: ProjectActor,
  projectId: string,
  deps: WikiServiceDeps = wikiServiceDeps,
) {
  const project = await projectFor(actor, projectId, deps)
  const [wiki, versions] = await Promise.all([
    getWiki(actor.teamId, projectId),
    wikiVersionHeads(actor.teamId, projectId),
  ])
  const page = await wikiView(project, actor, wiki, versions, deps.now())

  await stillThere(actor, project, deps)

  return page
}

/**
 * The update runs on the AI and computer of whoever turned it on. Anyone who edits the project can
 * turn it off or take it over with their own AI, but only its owner changes how much it runs.
 */
function nextAuto(actor: ProjectActor, before: WikiAuto, input: WikiSettings): WikiAuto {
  if (input.on === false) return { on: false, userId: '', perDay: input.perDay ?? before.perDay }
  const mine = before.userId === actor.userId

  if (before.on && !mine && !input.runtimeId)
    throw new AppError(403, 'project_wiki_not_yours', 'This update runs on the AI of someone else')
  const kept = mine ? before : undefined
  const runtimeId = input.runtimeId === undefined ? kept?.runtimeId : input.runtimeId
  const model = input.model === undefined ? kept?.model : input.model
  const on = input.on ?? before.on

  if (on && !runtimeId)
    throw new AppError(400, 'project_wiki_runtime_required', 'Choose one of your AIs first')

  return {
    on,
    userId: actor.userId,
    perDay: input.perDay === undefined ? before.perDay : input.perDay,
    ...(runtimeId ? { runtimeId } : {}),
    ...(model ? { model } : {}),
  }
}

export async function updateWikiSettings(
  actor: ProjectActor,
  projectId: string,
  input: WikiSettings,
  deps: WikiServiceDeps = wikiServiceDeps,
) {
  await projectFor(actor, projectId, deps, true)
  const now = deps.now()
  const wiki = await ensureWiki(actor.teamId, projectId, now)

  if (!wiki) return wikiProjectNotFound()
  const before = wiki.auto
  const auto = nextAuto(actor, before, input)

  if (auto.runtimeId && (auto.on || input.runtimeId))
    await checkOwnRuntime(actor, auto.runtimeId, deps)
  const same =
    before.on === auto.on &&
    before.userId === auto.userId &&
    before.runtimeId === auto.runtimeId &&
    before.model === auto.model

  // Another person or AI ends the writing under way, which would go on with the one before.
  await projectWikis().updateOne(
    { _id: projectId, teamId: actor.teamId },
    same
      ? { $set: { auto, updatedAt: now } }
      : {
          $set: { auto, updatedAt: now, state: 'idle' },
          $unset: { lease: '', error: '', failures: '', ...(auto.on ? {} : { pending: '' }) },
        },
  )
  if (auto.on && !same) await markWikiDue(actor.teamId, projectId, 'manual', now)

  return getWikiPage(actor, projectId, deps)
}

export async function queueWikiRefresh(
  actor: ProjectActor,
  projectId: string,
  deps: WikiServiceDeps = wikiServiceDeps,
) {
  await projectFor(actor, projectId, deps, true)
  const wiki = await getWiki(actor.teamId, projectId)

  if (!wiki?.auto.on)
    throw new AppError(409, 'project_wiki_auto_off', 'Turn on the Wiki updates first')
  await markWikiDue(actor.teamId, projectId, 'manual', deps.now())

  return { queued: true, revision: wiki.revision }
}
