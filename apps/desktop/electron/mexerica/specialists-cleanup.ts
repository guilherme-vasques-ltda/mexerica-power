import { BrowserWindow, dialog } from 'electron'

import { DISK_AREAS } from '../../shared/mexerica/disk-space.ts'
import { diskWords } from '../../shared/mexerica/disk-words.ts'
import {
  readCleanupOffer,
  readMaintenance,
  reportCleanup,
} from '../../shared/mexerica/specialists.ts'
import { getDeviceIdentity } from '../main/device-controller.ts'
import { activeLocaleCode, t } from '../main/i18n.ts'
import { owner } from '../main/local-ipc-owner.ts'
import { cleanDisk } from '../main/mexerica/disk-cleanup/index.ts'
import { onPageGone } from '../page-owner.ts'

import { request } from './json-request.ts'
import { duringRestartActivity } from './restart-activity.ts'

import type { Cleanup, ReadySpace } from '../../shared/mexerica/disk-cleanup.ts'
import type { DiskAreaId } from '../../shared/mexerica/disk-space.ts'
import type { IpcMainInvokeEvent } from 'electron'

const isHere = (deviceId: unknown) =>
  process.platform === 'darwin' && getDeviceIdentity().deviceId === deviceId

const isAreas = (value: unknown): value is DiskAreaId[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((id) => typeof id === 'string' && Object.hasOwn(DISK_AREAS, id))

/** What goes, by name and size, from what the app itself measured. */
function listOf(marked: ReadySpace) {
  const { areas, sizeOf } = diskWords(t, activeLocaleCode())

  return Object.entries(marked)
    .map(([id, bytes]) => {
      const size = t('up to {size}', { size: sizeOf(bytes) })

      return `${areas[id as DiskAreaId]()}: ${size}`
    })
    .join('\n')
}

/** Asked by the system, not by the page, so nothing drawn in the window can approve a removal. */
async function approved(window: BrowserWindow, signal: AbortSignal, marked: ReadySpace) {
  if (window.isDestroyed() || !window.isFocused() || signal.aborted) return false
  // eslint-disable-next-line no-restricted-properties -- Removing files requires a native confirmation.
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: t('Remove what you marked?'),
    detail: `${listOf(marked)}\n\n${t(
      'Only caches and builds are removed. Tools download or build them again when they need them, so the next use can be slower.',
    )}`,
    buttons: [t('Cancel'), t('Remove')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    signal,
  })

  return response === 1 && !signal.aborted
}

/**
 * The cleanup is approved and done on the Mac itself: no server, Bot or other device can ask for
 * it, and the window only names areas of the analysis it showed.
 */
export const cleanupChannels = {
  /** Null on another computer: there the window says where to open it. */
  'mexerica:maintenanceReady': async (
    event: IpcMainInvokeEvent,
    deviceId: unknown,
    scan: number,
  ): Promise<ReadySpace | null> => {
    owner(event)
    if (!isHere(deviceId)) return null

    return (await readCleanupOffer(request)) ? cleanDisk.ready(scan) : {}
  },
  /** Null when it was not approved, or nothing could start. */
  'mexerica:maintenanceClean': async (
    event: IpcMainInvokeEvent,
    teamId: string,
    deviceId: string,
    scan: number,
    ids: unknown,
  ): Promise<Cleanup | null> => {
    const contents = owner(event)
    const window = BrowserWindow.fromWebContents(contents)

    if (!window || !isHere(deviceId) || !isAreas(ids)) return null
    if (!(await readCleanupOffer(request)) || !(await readMaintenance(request, teamId)).on)
      return null
    const ready = await cleanDisk.ready(scan)
    const marked = Object.fromEntries(
      Object.entries(ready).filter(([id]) => ids.includes(id as DiskAreaId)),
    )
    const confirmed = Object.keys(marked) as DiskAreaId[]

    if (confirmed.length === 0) return null
    const page = new AbortController()
    const detach = onPageGone(contents, () => page.abort())
    const yes = await approved(window, page.signal, marked).finally(detach)
    const cleanup = yes ? await duringRestartActivity(() => cleanDisk.clean(scan, confirmed)) : null

    // The person has the receipt on screen even when the server could not keep it.
    if (cleanup) await reportCleanup(request, teamId, deviceId, cleanup).catch(() => undefined)

    return cleanup
  },
}
