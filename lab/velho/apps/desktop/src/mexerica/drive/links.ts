import { safeId } from '../files/contract.ts'

import { DRIVE_BROWSER, DRIVE_LINK } from './contract.ts'

import type { DriveTarget } from './contract'
import type { DriveItem } from './items'

export type DriveLink = { target: DriveTarget; folder?: string; fileId?: string }

/** No provider URLs or credentials. A personal path is meaningful only to its owner. */
export function driveLinkFilter(item: DriveItem, userId: string, stable: boolean) {
  if (item.type === 'document') return DRIVE_BROWSER + item.doc.id
  const { scope, ref } = item.target
  const owner = scope === 'personal' ? userId : (ref ?? '')
  const path = item.type === 'folder' ? item.path : stable ? null : item.file.folder
  const file = item.type === 'file' ? item.file.id : null

  return DRIVE_LINK + JSON.stringify([scope, owner, path, file])
}

export function parseDriveLink(value: string, userId: string): DriveLink | null {
  try {
    const raw: unknown = JSON.parse(value)

    if (!Array.isArray(raw) || raw.length !== 4) return null
    const [scope, ref, folder, id] = raw as unknown[]
    let target: DriveTarget

    if (scope === 'personal' && ref === userId) target = { scope }
    else if (scope === 'team' && ref === '') target = { scope }
    else if (scope === 'group' || scope === 'bot') target = { scope, ref: safeId(ref) }
    else return null
    if (folder !== null && (typeof folder !== 'string' || folder.length > 1024)) return null
    if (id === null && !folder) return null

    return {
      target,
      ...(folder === null ? {} : { folder }),
      ...(id === null ? {} : { fileId: safeId(id) }),
    }
  } catch {
    return null
  }
}
