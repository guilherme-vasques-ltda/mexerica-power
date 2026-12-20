// Where each person's computers keep a project (MEP-1314, Pastas): the state only. The path itself
// stays on the computer; the server keeps, per person, project and computer, an opaque reference,
// the computer's name and whether each repository's folder is ready.
import { createHash } from 'node:crypto'

import { z } from 'zod'

import { db } from '@/lib/db'

import type { ProjectDoc } from './schema'

export type FolderState = 'default' | 'chosen' | 'moved'
export type RepoFolderState = 'ready' | 'missing'

type FolderDoc = {
  _id: string
  teamId: string
  projectId: string
  userId: string
  device: string
  label: string
  folder: FolderState
  repos: { fullName: string; state: RepoFolderState }[]
  updatedAt: Date
}

export type FolderOwner = { teamId: string; userId: string; projectId: string }

export const projectFolders = () => db().collection<FolderDoc>('mexerica_project_folders')

/** An opaque reference the computer derives; never its hardware id. */
export const DEVICE_REF = /^[a-f0-9]{32}$/u
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/u
// eslint-disable-next-line no-control-regex
const label = z.string().transform((value) => value.replace(/[\u0000-\u001f\u007f]/gu, '').trim())

export const folderReportSchema = z
  .object({
    label: label.pipe(z.string().min(1).max(80)),
    folder: z.enum(['default', 'chosen', 'moved']),
    repos: z
      .array(
        z
          .object({ fullName: z.string().regex(REPO), state: z.enum(['ready', 'missing']) })
          .strict(),
      )
      .max(20),
  })
  .strict()

export type FolderReport = z.infer<typeof folderReportSchema>

const idOf = (owner: FolderOwner, device: string) =>
  createHash('sha256')
    .update([owner.teamId, owner.projectId, owner.userId, device].join('\0'))
    .digest('hex')

const inProject = (project: ProjectDoc) => {
  const names = new Set(project.repos.map((repo) => repo.fullName.toLowerCase()))

  return (fullName: string) => names.has(fullName.toLowerCase())
}

/** What one of the person's computers says about the project; repositories not in it are dropped. */
export async function reportFolders(
  owner: FolderOwner,
  project: ProjectDoc,
  device: string,
  report: FolderReport,
  now = new Date(),
) {
  const keep = inProject(project)
  const doc: FolderDoc = {
    _id: idOf(owner, device),
    ...owner,
    device,
    label: report.label,
    folder: report.folder,
    repos: report.repos.filter((repo) => keep(repo.fullName)),
    updatedAt: now,
  }

  await projectFolders().replaceOne({ _id: doc._id }, doc, { upsert: true })

  return serialize(doc, keep)
}

function serialize(doc: FolderDoc, keep: (fullName: string) => boolean) {
  return {
    device: doc.device,
    label: doc.label,
    folder: doc.folder,
    repos: doc.repos.filter((repo) => keep(repo.fullName)),
    updatedAt: doc.updatedAt.toISOString(),
  }
}

/** The person's own computers for this project, newest report first. Never anyone else's. */
export async function readFolders(owner: FolderOwner, project: ProjectDoc) {
  const docs = await projectFolders()
    .find({ teamId: owner.teamId, projectId: owner.projectId, userId: owner.userId })
    .sort({ updatedAt: -1 })
    .limit(50)
    .toArray()
  const keep = inProject(project)

  return docs.map((doc) => serialize(doc, keep))
}

/** A computer the person no longer uses for the project. */
export async function forgetFolder(owner: FolderOwner, device: string) {
  await projectFolders().deleteOne({ _id: idOf(owner, device) })
}

/** People who stop seeing a project lose what their computers said about it. */
export async function keepFoldersOfViewers(project: ProjectDoc) {
  if (project.visibility === 'team') return
  const viewers = [
    project.createdBy,
    ...(project.visibility === 'members' ? project.memberIds : []),
  ]

  await projectFolders().deleteMany({
    teamId: project.teamId,
    projectId: project._id,
    userId: { $nin: viewers },
  })
}

export async function removeProjectFolders(teamId: string, projectId: string) {
  await projectFolders().deleteMany({ teamId, projectId })
}
