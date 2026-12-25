// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The components downloaded on demand (plugin-components.ts) as the Plugins page reaches them:
// one action at a time per component, the newest signed version read when the page asks, and
// every change pushed to the windows.
import { BrowserWindow } from 'electron'

import { COMPONENT_IDS, isComponentId } from '../../shared/mexerica/plugin-components.ts'

import { ComponentError } from './plugin-components.ts'
import { wacliBuild, wacliStore } from './wacli-component.ts'
import { whatsappBridgeStore } from './whatsapp-bridge-component.ts'

import type {
  ComponentAction,
  ComponentId,
  ComponentProblem,
  ComponentStatus,
} from '../../shared/mexerica/plugin-components.ts'
import type { ComponentStore } from './plugin-components.ts'

const CHECK_EVERY_MS = 6 * 60 * 60_000
const ACTIONS: ReadonlySet<unknown> = new Set<ComponentAction>([
  'install',
  'update',
  'rollback',
  'uninstall',
])

type Version = { version: string }
/** What the page needs of a component, however its files are obtained. */
type Store = {
  state(): { installed?: Version; previous?: Version }
  available(): Promise<Version>
  install(): Promise<{ installed?: Version }>
  rollback(): unknown
  uninstall(): unknown
  /** The path the person runs, for a tool used by hand. */
  program?: string
}

type Entry = {
  store: () => Store
  latest?: Version
  checkedAt?: number
  busy?: ComponentStatus['busy']
  problem?: ComponentProblem
}

const wacli = wacliStore()

const entries: Record<ComponentId, Entry> = {
  'whatsapp-bridge': { store: (): ComponentStore => whatsappBridgeStore() },
  wacli: { store: () => wacli },
}

/** The components this computer can have: wacli only where its project publishes a program. */
const offered = () => COMPONENT_IDS.filter((id) => id !== 'wacli' || wacliBuild() !== undefined)

export function problemOf(error: unknown): ComponentProblem {
  if (!(error instanceof ComponentError)) return 'other'
  if (error.code === 'unsigned' || error.code === 'invalid-feed') return 'unsigned'
  if (
    error.code === 'checksum' ||
    error.code === 'older' ||
    error.code === 'download' ||
    error.code === 'unsupported' ||
    error.code === 'foreign'
  )
    return error.code

  return 'other'
}

function statusOf(id: ComponentId): ComponentStatus {
  const entry = entries[id]
  let state: ReturnType<Store['state']> = {}
  let program: string | undefined

  try {
    const store = entry.store()

    state = store.state()
    program = store.program
  } catch {
    // An unreadable folder reads as not installed; installing writes it again.
  }

  return {
    id,
    ...(state.installed ? { installed: state.installed.version } : {}),
    ...((state.installed || entry.problem === 'foreign') && program ? { program } : {}),
    ...(state.previous ? { previous: state.previous.version } : {}),
    ...(entry.latest ? { latest: entry.latest.version } : {}),
    ...(entry.busy ? { busy: entry.busy } : {}),
    ...(entry.problem ? { problem: entry.problem } : {}),
  }
}

export const componentStatuses = (): ComponentStatus[] => offered().map(statusOf)

function broadcast() {
  const state = componentStatuses()

  for (const win of BrowserWindow.getAllWindows())
    win.webContents.send('mexerica:components:state', state)
}

async function run(
  id: ComponentId,
  busy: NonNullable<ComponentStatus['busy']>,
  work: () => Promise<unknown>,
) {
  const entry = entries[id]

  if (entry.busy) return
  entry.busy = busy
  delete entry.problem
  broadcast()
  try {
    await work()
  } catch (error) {
    entry.problem = problemOf(error)
    console.warn(
      `Plugin component ${id} ${busy} failed: ${error instanceof Error ? error.message : String(error)}`,
    )
  } finally {
    delete entry.busy
    broadcast()
  }
}

async function check(id: ComponentId) {
  const entry = entries[id]

  await run(id, 'check', async () => {
    entry.latest = await entry.store().available()
    entry.checkedAt = Date.now()
  })
}

export async function checkComponents(force = false): Promise<ComponentStatus[]> {
  await Promise.all(
    offered()
      .filter((id) => force || Date.now() - (entries[id].checkedAt ?? 0) > CHECK_EVERY_MS)
      .map(check),
  )

  return componentStatuses()
}

export async function componentAction(id: ComponentId, action: ComponentAction) {
  const entry = entries[id]

  await run(id, action, async () => {
    const store = entry.store()

    if (action === 'install' || action === 'update') {
      entry.latest = (await store.install()).installed
    } else if (action === 'rollback') store.rollback()
    else store.uninstall()
  })

  return componentStatuses()
}

export const pluginComponentChannels = {
  'mexerica:components': () => {
    void checkComponents()

    return componentStatuses()
  },
  'mexerica:componentsCheck': () => checkComponents(true),
  'mexerica:componentAction': (_e: unknown, id: unknown, action: unknown) =>
    isComponentId(id) && ACTIONS.has(action)
      ? componentAction(id, action as ComponentAction)
      : componentStatuses(),
}
