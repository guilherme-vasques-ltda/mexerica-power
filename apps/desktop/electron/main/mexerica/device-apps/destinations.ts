// The calendars, lists and Notes folders the person released to Bots on Desktop's Device apps
// screen, kept on this Mac because EventKit's and Notes' ids are its own. Only ids and the `default`
// marker are kept, never a title. With nothing saved, the default calendar, list and Notes folder are
// released, and a file saved before Notes releases its default folder; a file that cannot be read
// releases nothing until the person chooses again.

import {
  DEFAULT_DESTINATION,
  isDestinationApp,
  isSystemStatus,
} from '../../../../src/mexerica/device-apps/contract.ts'
import { t } from '../../i18n.ts'

import { readIfThere, saveAtomically } from './json-file.ts'

import type { HelperRun } from './helper.ts'
import type { HelperRequest } from './protocol.ts'
import type {
  DeviceDestination,
  DeviceDestinationApp,
  DeviceDestinations,
} from '../../../../src/mexerica/device-apps/contract.ts'

export type Released = Record<DeviceDestinationApp, string[]>

export const RELEASED_BY_DEFAULT: Released = {
  calendar: [DEFAULT_DESTINATION],
  reminders: [DEFAULT_DESTINATION],
  notes: [DEFAULT_DESTINATION],
}
const NOTHING: Released = { calendar: [], reminders: [], notes: [] }
const MAX_ID = 300
const MAX_IDS = 200

export const isDestinationId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= MAX_ID

const isIds = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= MAX_IDS && value.every(isDestinationId)

/** The same rule the helper writes by: a writable one, released by its id or as the default. */
export const isReleased = (released: readonly string[], id: string, isDefault: boolean) =>
  released.includes(id) || (isDefault && released.includes(DEFAULT_DESTINATION))

export type DestinationStore = {
  read: () => Released
  /** Adds or removes ids, or the marker, for one app; answers what is released afterwards. */
  set: (app: DeviceDestinationApp, targets: readonly string[], on: boolean) => Released
}

function parsed(text: string): Released {
  try {
    const value = JSON.parse(text) as Partial<Record<DeviceDestinationApp, unknown>> | null
    const notes = value?.notes ?? RELEASED_BY_DEFAULT.notes

    return isIds(value?.calendar) && isIds(value.reminders) && isIds(notes)
      ? { calendar: value.calendar, reminders: value.reminders, notes }
      : NOTHING
  } catch {
    return NOTHING
  }
}

export function destinationStore(file: string): DestinationStore {
  const read = (): Released => {
    let text: string | undefined

    try {
      text = readIfThere(file)
    } catch {
      return NOTHING
    }

    return text === undefined ? RELEASED_BY_DEFAULT : parsed(text)
  }

  return {
    read,
    set: (app, targets, on) => {
      const now = read()
      const ids = new Set(now[app])

      for (const target of targets) {
        if (on) ids.add(target)
        else ids.delete(target)
      }
      const next = { ...now, [app]: [...ids] }

      if (!isIds(next[app])) throw new Error('not a list of calendar ids')
      saveAtomically(file, next)

      return next
    },
  }
}

type Item = { id?: unknown; title?: unknown; default?: unknown; local?: unknown }

function destinationOf(item: Item, released: readonly string[]): DeviceDestination[] {
  if (!isDestinationId(item.id) || typeof item.title !== 'string') return []
  const isDefault = item.default === true

  return [
    {
      id: item.id,
      title: item.title,
      isDefault,
      local: item.local === true,
      released: isReleased(released, item.id, isDefault),
    },
  ]
}

/** The helper's `list_destinations` answer for the screen, each marked by what is released. */
export function destinationsOf(answer: unknown, released: readonly string[]): DeviceDestinations {
  const value = answer as { ok?: unknown; data?: { status?: unknown; items?: unknown } } | null
  const data = value?.ok === true ? value.data : undefined
  const items: unknown[] = Array.isArray(data?.items) ? data.items : []

  return {
    status: isSystemStatus(data?.status) ? data.status : 'unsupported',
    items: items.flatMap((item) =>
      typeof item === 'object' && item !== null ? destinationOf(item as Item, released) : [],
    ),
  }
}

const NOT_RELEASED: Record<string, () => string> = {
  calendar_not_released: () => t('This calendar is not released to Bots'),
  list_not_released: () => t('This list is not released to Bots'),
  folder_not_released: () => t('This Notes folder is not released to Bots'),
}

/** A refusal for a calendar, list or folder not released keeps its code and reads in the app's language. */
function explained(answer: unknown): unknown {
  const error = (answer as { ok?: unknown; error?: { code?: unknown; message?: unknown } } | null)
    ?.error
  const reason = typeof error?.message === 'string' ? error.message : ''

  if (error?.code !== 'unsupported' || !Object.hasOwn(NOT_RELEASED, reason)) return answer

  return {
    ok: false,
    error: { code: 'unsupported', message: `${reason}: ${NOT_RELEASED[reason]()}` },
  }
}

/**
 * Runs a Calendar, Reminders or Notes call with what the person released, which only this process sets:
 * a bot's `args` never carry it, since ops.ts drops every field it does not name. Read when the
 * call runs, so a write goes by the list as it is then.
 */
export async function runWithReleased(
  request: HelperRequest,
  released: () => Released,
  run: HelperRun,
): Promise<unknown> {
  if (!isDestinationApp(request.app)) return run(request)

  return explained(
    await run({ ...request, args: { ...request.args, released: released()[request.app] } }),
  )
}
