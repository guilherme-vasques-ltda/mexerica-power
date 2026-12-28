import { t } from '../../i18n/index.ts'

import {
  changeDrive,
  createDocument,
  listDocuments,
  listDriveFiles,
  readDocument,
} from './client.ts'
import { itemFolder, itemName } from './items.ts'
import { targetKey } from './library.ts'
import { unanswered } from './failures.ts'

import type { DriveEntry, DriveTarget } from './contract'
import type { Failure } from './failures'
import type { DriveItem } from './items'

/** The most files the server lists in one folder: past it, a copy could miss some unseen. */
const LISTED = 1000

export class TooManyFiles extends Error {}

type Step = { name: string; run: () => Promise<unknown> }

async function duplicateDocument(teamId: string, id: string, folder: string, title?: string) {
  const { scope, ref, content, template, ...original } = await readDocument(teamId, id)

  await createDocument(teamId, {
    scope,
    ...(ref === undefined ? {} : { ref }),
    title: title ?? original.title,
    folder,
    template,
    content,
  })
}

const copyFile = (teamId: string, target: DriveTarget, id: string, folder: string) =>
  changeDrive(teamId, { kind: 'copyFile', target, id, folder })

/** "Plan (2)", "Plan (3)"…, the way the server names a second file. */
function freeFolder(path: string, taken: Set<string>) {
  let n = 2

  while (taken.has(`${path} (${String(n)})`)) n++

  return `${path} (${String(n)})`
}

const inside = (folder: string, path: string) => folder === path || folder.startsWith(`${path}/`)

/** Reads the whole folder before anything is made, so one that cannot be read leaves no trace. */
async function folderSteps(
  teamId: string,
  userId: string,
  target: DriveTarget,
  path: string,
): Promise<Step[]> {
  const parent = path.slice(0, Math.max(0, path.lastIndexOf('/')))
  const [around, entries] = await Promise.all([
    listDriveFiles(teamId, target, parent),
    listDocuments(teamId),
  ])
  const documents = entries.filter(
    (doc: DriveEntry) =>
      !doc.archived &&
      targetKey(doc) === targetKey(target) &&
      (doc.scope !== 'personal' || doc.ownerId === userId),
  )
  const depth = path.split('/').length
  const taken = new Set([
    ...around.folders.map((name) => (parent ? `${parent}/${name}` : name)),
    ...documents.map((doc) => doc.folder.split('/').slice(0, depth).join('/')),
  ])
  const to = freeFolder(path, taken)
  const moved = (folder: string) => to + folder.slice(path.length)
  const steps: Step[] = []
  const folders = [path]

  for (const folder of folders) {
    const listing = await listDriveFiles(teamId, target, folder)

    if (listing.files.length >= LISTED) throw new TooManyFiles()
    steps.push({
      name: folder.slice(folder.lastIndexOf('/') + 1),
      run: () => changeDrive(teamId, { kind: 'createFolder', target, folder: moved(folder) }),
    })
    for (const { id, name } of listing.files)
      steps.push({ name, run: () => copyFile(teamId, target, id, moved(folder)) })
    folders.push(...listing.folders.map((name) => `${folder}/${name}`))
  }
  for (const doc of documents)
    if (inside(doc.folder, path))
      steps.push({
        name: doc.title,
        run: () => duplicateDocument(teamId, doc.id, moved(doc.folder)),
      })

  return steps
}

/** Makes a second one beside the first. What could not be copied is returned; the rest stays. */
export async function duplicateItem(teamId: string, userId: string, item: DriveItem) {
  const folder = itemFolder(item)

  if (item.type === 'file') {
    await copyFile(teamId, item.target, item.file.id, folder)

    return []
  }
  if (item.type === 'document') {
    const title = t('Copy of {title}', { title: itemName(item) }).slice(0, 160)

    await duplicateDocument(teamId, item.doc.id, folder, title)

    return []
  }
  const failed: Failure[] = []
  const steps = await folderSteps(teamId, userId, item.target, item.path)

  for (const [index, step] of steps.entries()) {
    try {
      await step.run()
    } catch (error) {
      // Without the folder itself there is nowhere to copy to.
      if (index === 0) throw error
      const left = unanswered(error) ? steps.slice(index) : [step]

      failed.push(...left.map(({ name }) => ({ name, error })))
      if (left.length > 1) break
    }
  }

  return failed
}
