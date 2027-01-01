// The Drive folder made for a project (MEP-2830): in its maker's own Drive while only they see the
// project, in the team's while the whole team does. Drive cannot keep one for a few people, so a
// project for chosen people gets none. Sharing the project later moves and shares nothing.
import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { fileName } from '../bot-storage/names'
import { createFolder, folderExists } from '../drive/folders'

import { canEditProject, canSeeProject } from './access'
import { folderFor } from './schema'
import { projects } from './store'

import type { SpaceAccess } from '../bot-storage/access'
import type { StorageSpace } from '../bot-storage/types'
import type { ProjectDoc } from './schema'
import type { ProjectActor } from './service'

/** The project's name as one folder: a slash in it never makes two. */
function folderName(name: string) {
  let folder = name
    .split(/[/\\:*?"<>|]/u)
    .map((part) => part.trim())
    .filter(Boolean)
    .join('-')

  while (folder.endsWith('.')) folder = folder.slice(0, -1).trimEnd()

  return fileName(folder) ?? folderFor(name)
}

/** The folder the project already has in this space. */
const folderIn = (project: ProjectDoc, space: StorageSpace) =>
  space.kind === 'team'
    ? project.driveFolder
    : project.personalDriveFolder?.ownerId === space.ref
      ? project.personalDriveFolder.path
      : undefined

/**
 * Makes the project's folder in the Drive of who sees it, and points the project at it. Asked again,
 * it answers the folder already there. A name in use, by a folder, a file or a document, is never
 * taken over: the project would adopt what someone else keeps.
 */
export async function makeProjectFolder(
  who: ProjectActor,
  projectId: string,
  root: string,
  open: (kind: 'personal' | 'team') => Promise<SpaceAccess>,
): Promise<ProjectDoc> {
  const own = { _id: projectId, teamId: who.teamId }
  const project = await projects().findOne(own)

  if (!project || !canSeeProject(project, who.userId))
    throw new AppError(404, 'project_not_found', 'Project not found')
  if (!canEditProject(project, who.userId, who.role))
    throw new AppError(403, 'forbidden', 'Only its maker or an administrator changes a project')
  const { visibility } = project

  if (visibility === 'members')
    throw new AppError(409, 'project_folder_members', 'A project for chosen people gets no folder')
  const { space, write } = await open(visibility === 'team' ? 'team' : 'personal')

  if (!write) throw new AppError(403, 'storage_read_only', 'You can only view these files')
  const base = `${root}/${folderName(project.name)}`
  const paths = [
    base,
    ...Array.from({ length: 19 }, (_, n) => `${base} (${String(n + 2)})`),
    `${base} (${randomUUID().slice(0, 8)})`,
  ]

  for (const path of paths) {
    let saved: ProjectDoc | null = null

    // One write for both: a request that stops halfway leaves no folder behind for the next to miss.
    await withTransaction(async (session) => {
      saved = null
      const now = await projects().findOne(own, { session })

      if (now?.visibility !== visibility)
        throw new AppError(
          409,
          'project_changed',
          'The project changed elsewhere; refresh and retry',
        )
      const kept = folderIn(now, space)

      if (kept && (await folderExists(space, kept))) {
        saved = now

        return
      }
      if (await folderExists(space, path)) return
      if (!(await createFolder(space, path, session)).created) return
      saved = await projects().findOneAndUpdate(
        own,
        {
          ...(space.kind === 'team'
            ? {
                $set: { driveFolder: path, updatedAt: new Date() },
                $unset: { personalDriveFolder: '' },
              }
            : {
                $set: {
                  personalDriveFolder: { ownerId: space.ref, path },
                  updatedAt: new Date(),
                },
                $unset: { driveFolder: '' },
              }),
          $inc: { revision: 1 },
        },
        { session, returnDocument: 'after' },
      )
    })
    if (saved) return saved
  }
  throw new AppError(409, 'project_folder_taken', 'Too many folders share this name')
}
