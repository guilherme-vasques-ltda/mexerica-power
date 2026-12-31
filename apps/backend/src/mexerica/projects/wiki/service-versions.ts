// Reading versions and undoing one: only what the person sees is shown or changed.
import { AppError } from '@/lib/errors'

import { wikiView } from './present'
import { eyesFor, versionView } from './present-versions'
import { saveBook } from './save'
import { projectFor, savedOr, stillThere, wikiServiceDeps } from './service-access'
import { getWiki, wikiVersionHeads, wikiVersions } from './store'
import { planUndo } from './undo'

import type { ProjectActor } from '../service'
import type { WikiServiceDeps } from './service-access'

async function readVersions(actor: ProjectActor, projectId: string) {
  const [wiki, rows] = await Promise.all([
    getWiki(actor.teamId, projectId),
    wikiVersions(actor.teamId, projectId),
  ])

  return { wiki: wiki ?? { pages: [], blocks: [], revision: 0 }, rows }
}

export async function listWikiVersions(
  actor: ProjectActor,
  projectId: string,
  deps: WikiServiceDeps = wikiServiceDeps,
) {
  const project = await projectFor(actor, projectId, deps)
  const { wiki, rows } = await readVersions(actor, projectId)
  const eyes = await eyesFor(project, actor.userId, [wiki, ...rows])
  const items = rows
    .map((row, index) => ({ row, view: versionView(eyes, row, rows[index + 1], wiki) }))
    // A version whose every change is hidden is not mentioned at all.
    .filter(({ row, view }) => view.changes.length > 0 || !row.changes.length)
    .map(({ view }) => view)

  await stillThere(actor, project, deps)

  return { revision: wiki.revision, items }
}

async function versionPair(actor: ProjectActor, projectId: string, revision: number) {
  const { wiki, rows } = await readVersions(actor, projectId)
  const at = rows.findIndex((row) => row.revision === revision)
  const row = rows[at]

  if (!row) throw new AppError(404, 'project_wiki_version_not_found', 'Version not found')

  return { wiki, row, previous: rows[at + 1] }
}

export async function readWikiVersion(
  actor: ProjectActor,
  projectId: string,
  revision: number,
  deps: WikiServiceDeps = wikiServiceDeps,
) {
  const project = await projectFor(actor, projectId, deps)
  const { wiki, row, previous } = await versionPair(actor, projectId, revision)
  const eyes = await eyesFor(project, actor.userId, [wiki, row, ...(previous ? [previous] : [])])
  const view = versionView(eyes, row, previous, wiki, true)

  await stillThere(actor, project, deps)

  return view
}

export async function undoWikiVersion(
  actor: ProjectActor,
  projectId: string,
  revision: number,
  expectedRevision: number,
  deps: WikiServiceDeps = wikiServiceDeps,
) {
  const project = await projectFor(actor, projectId, deps, true)
  const { wiki, row, previous } = await versionPair(actor, projectId, revision)

  if (!previous)
    throw new AppError(409, 'project_wiki_not_undoable', 'This version cannot be undone')
  const eyes = await eyesFor(project, actor.userId, [wiki, row, previous])
  const plan = (current: Parameters<typeof planUndo>[0]['current']) =>
    planUndo({ current, before: previous, after: row, see: eyes.book })
  const { undone, notUndone } = plan(wiki)
  const now = deps.now()

  if (undone.length)
    savedOr(
      await saveBook({
        teamId: actor.teamId,
        projectId,
        now,
        when: { revision: expectedRevision },
        author: actor.userId,
        reasons: ['manual'],
        undoOf: revision,
        apply: (current) => plan(current).book,
      }),
    )
  const [saved, heads] = await Promise.all([
    getWiki(actor.teamId, projectId),
    wikiVersionHeads(actor.teamId, projectId),
  ])
  const page = await wikiView(project, actor, saved, heads, now)

  await stillThere(actor, project, deps)

  return { ...page, undo: { revision, undone, notUndone } }
}
