// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'
import { BOT_FOLDERS } from '../files/contract.ts'

import type { DriveChoices, DriveEntry, DriveTarget } from './contract'
import type { DrivePage } from '../../lib/teamOverviewNav'
import type { FileListing } from '../files/contract'

export type Location = {
  target: DriveTarget | null
  folder: string
  search: string
  category: 'active' | 'templates' | 'archived' | 'trash'
}

/** Where a page starts; a folder, when given, is one of the team's. */
export function start(page: DrivePage, folder = ''): Location {
  return {
    target: page === 'team.drive' ? { scope: folder ? 'team' : 'personal' } : null,
    folder,
    search: '',
    category: 'active',
  }
}

export function targetKey(target: DriveTarget | null) {
  if (!target) return 'all'

  return target.scope === 'bot' || target.scope === 'group'
    ? `${target.scope}:${target.ref}`
    : target.scope
}

export function scopeOptions(choices: DriveChoices) {
  const options: { target: DriveTarget; label: string }[] = [
    { target: { scope: 'personal' }, label: t('Personal') },
    { target: { scope: 'team' }, label: t('Team') },
  ]

  for (const { id, name } of choices.groups)
    options.push({ target: { scope: 'group', ref: id }, label: t('Channel · {name}', { name }) })
  for (const { id, name } of choices.bots)
    options.push({ target: { scope: 'bot', ref: id }, label: t('Bot · {name}', { name }) })

  return options.map((option) => ({ ...option, value: targetKey(option.target) }))
}

/** Bot files have fixed roots. A document project may also have an arbitrary path. */
export function canListFiles({ target, folder, category }: Location) {
  if (!target || category !== 'active') return false
  if (target.scope !== 'bot') return true
  const [root] = folder.split('/')

  return root === 'artifacts' || root === 'gerados' || BOT_FOLDERS.some((name) => name === folder)
}

/** Where a folder can be made or changed: a Bot's own roots are fixed, and so are most of them. */
export function canHoldFolders({ target, folder, category }: Location) {
  if (!target || category !== 'active' || folder.split('/').length > 7) return false

  return target.scope !== 'bot' || /^(?:artifacts|gerados)(?:\/|$)/u.test(folder)
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Search descends through the document list. Storage only returns files in the current folder. */
export function browse(
  entries: DriveEntry[],
  listing: FileListing | undefined,
  location: Location,
  page: DrivePage,
) {
  const { target, folder, search, category } = location
  const folders = new Set(listing?.folders)
  // The server searches published text as well as titles, including words outside the preview.
  const term = page === 'team.wiki' ? '' : fold(search.trim())
  const prefix = folder ? `${folder}/` : ''
  const docs: DriveEntry[] = []

  if (page === 'team.drive' && target?.scope === 'bot' && !folder && category === 'active')
    for (const root of BOT_FOLDERS) folders.add(root)
  for (const doc of category === 'trash' ? [] : entries) {
    if (target && targetKey(doc) !== targetKey(target)) continue
    if (doc.archived !== (category === 'archived')) continue
    if (category === 'templates' && !doc.template) continue
    if (doc.folder !== folder && !doc.folder.startsWith(prefix)) continue
    if (term) {
      if (fold(`${doc.folder}/${doc.title}`).includes(term)) docs.push(doc)
    } else if (doc.folder === folder) docs.push(doc)
    else folders.add(doc.folder.slice(prefix.length).split('/')[0])
  }

  docs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  return {
    folders: [...folders]
      .filter((name) => fold(name).includes(term))
      .sort((a, b) => a.localeCompare(b)),
    docs,
    files: (listing?.files ?? []).filter((file) => fold(file.name).includes(term)),
  }
}

export async function importText(file: File) {
  if (!/\.(md|txt)$/iu.test(file.name) || file.size > 1_000_000)
    throw new Error('Invalid text file')
  const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())

  if (content.length > 250_000 || content.includes('\0')) throw new Error('Invalid document')

  return { title: file.name.replace(/\.(md|txt)$/iu, '').slice(0, 160), content }
}
