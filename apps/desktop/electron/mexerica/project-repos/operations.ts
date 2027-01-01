// Points one repository of a project to the folder the person already has on this computer, or stops
// doing so (MEP-2839). The renderer only names the project and the repository: both come from the
// server, and the folder from a native dialog.
import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { FOLDER_MOVED } from '../../../shared/mexerica/project-folders.ts'
import { folderIdentity, isInside } from '../../project-workspaces/paths.ts'
import { defaultProjectFolder, holdsAppData, tooBroad } from '../project-folders-core.ts'

import { folderName, isCheckoutOf, placeLink, removeLink, sameRepo, swapLink } from './linked.ts'

import type { LinkRefusal } from '../../../shared/mexerica/project-folders.ts'
import type { LinkedRepo, RepoKey } from './linked.ts'

type Project = { id: string; folder: string; repos: { fullName: string }[] }
type Answer =
  { ok: true; value: unknown } | { ok: false; status: number; message: string; code?: LinkRefusal }

export type LinkOperation = {
  kind: 'locateRepo' | 'unlinkRepo'
  projectId: string
  fullName: string
}

export type LinkDeps = {
  owner: string
  /** Where the app keeps its own data. */
  appData: string
  project: () => Promise<Project | null>
  localFolder: (target: { projectId: string; folder: string }) => Promise<string | null>
  look: (target: { projectId: string; folder: string; repos: string[] }) => Promise<unknown>
  /** The native folder picker; null when the person gave up. */
  pick: (defaultPath: string) => Promise<string | null>
  links: { read: () => LinkedRepo[]; write: (links: LinkedRepo[]) => void }
  /** What the app may link by itself later: not what the person let go, until they locate it. */
  finds?: { accept: (key: RepoKey) => void; decline: (key: RepoKey) => void }
}

const refuse = (code: LinkRefusal): Answer => ({
  ok: false,
  status: 422,
  message: 'This folder cannot be used for the repository',
  code,
})

export async function runRepoLink(
  teamId: string,
  op: LinkOperation,
  deps: LinkDeps,
): Promise<Answer> {
  const project = await deps.project()
  const fullName = project?.repos.find((repo) => repo.fullName === op.fullName)?.fullName

  if (!project || !fullName) throw new Error('Invalid repository')
  const look = async (): Promise<Answer> => ({
    ok: true,
    value: await deps.look({
      projectId: project.id,
      folder: project.folder,
      repos: project.repos.map((repo) => repo.fullName),
    }),
  })
  const key: RepoKey = { owner: deps.owner, teamId, projectId: project.id, fullName }
  const before = deps.links.read().find((item) => sameRepo(item, key))
  const others = () => deps.links.read().filter((item) => !sameRepo(item, key))

  const unlink = async () => {
    if (before) {
      await removeLink(before)
      deps.links.write(others())
    }

    return look()
  }

  if (op.kind === 'unlinkRepo') {
    deps.finds?.decline(key)

    return unlink()
  }
  const root = await deps.localFolder({ projectId: project.id, folder: project.folder })

  if (root === null)
    return { ok: false, status: FOLDER_MOVED, message: 'The project folder moved on this computer' }
  const picked = await deps.pick(before?.path ?? defaultProjectFolder(project.folder))

  if (picked === null) return look()
  const folder = await folderIdentity(picked)

  if (
    tooBroad(folder.path) ||
    isInside(folder.path, root) ||
    (await holdsAppData(folder.path, deps.appData))
  )
    return refuse('too_broad')
  if (!(await isCheckoutOf(folder.path, fullName))) return refuse('other_repository')
  deps.finds?.accept(key)
  if (before?.path === folder.path && before.identity === folder.identity) {
    const { auto, ...own } = before

    if (auto) deps.links.write([...others(), own])

    return look()
  }
  // The copy in the project's own folder needs no link.
  if (folder.path === path.join(await realpath(root).catch(() => root), folderName(fullName)))
    return unlink()
  const placed = await placeLink(
    root,
    { ...key, ...folder },
    others().flatMap((item) => (item.root === root ? [item.name] : [])),
  )

  deps.links.write([...others(), before ? await swapLink(before, placed) : placed])

  return look()
}
