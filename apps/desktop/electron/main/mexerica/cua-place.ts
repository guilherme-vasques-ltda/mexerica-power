// Where the actions of one call go, as the computer shows it now (MEP-1818): each window is still
// there, still the same app, and still takes this input. A long input asks again before each part
// (MEP-1926), always against the open windows and never against the first answer.
import { actionRefusal, inFront } from '../../mexerica/cua-destination.ts'
import { needsWholeWindow, WHOLE_READ, wholeWindow } from '../../mexerica/cua-seen.ts'

import type { GrantedApp } from '../../mexerica/cua-app-identity.ts'
import type { Place } from '../../mexerica/cua-destination.ts'
import type { Action } from '../../mexerica/cua-lock.ts'
import type { SeenElement, SeenWindow } from '../../mexerica/cua-seen.ts'
import type { CuaToolResult } from '../local-runtime/cua-host.ts'

type Args = Record<string, unknown>
type Open = { pid: number; window_id: number; title?: string }
type Deps = {
  look: (tool: string, args: Args) => Promise<CuaToolResult>
  appOf: (pid: number, window: number) => Promise<GrantedApp | null>
  platform: NodeJS.Platform
  seen: ReadonlyMap<string, SeenWindow>
  batch: Args
}

const GONE =
  'Computer input is blocked because the destination cannot be verified. This window is no longer there; call list_windows and use a current one.'

export const windowKey = (pid: unknown, window: unknown) => `${String(pid)}:${String(window)}`
export const rows = <T>(result: CuaToolResult, field: string): T[] => {
  const value = (result as { structuredContent?: Args }).structuredContent?.[field]

  return Array.isArray(value) ? (value as T[]) : []
}

export class CuaPlaces {
  private before: Open[] | undefined
  private readonly apps = new Map<string, string>()
  private readonly wholes = new Map<string, SeenWindow>()
  private readonly deps: Deps

  constructor(deps: Deps) {
    this.deps = deps
  }

  /** The apps these actions reach, or why they may not run. */
  async judge(actions: readonly Action[]): Promise<{ apps: GrantedApp[] } | { refusal: string }> {
    const { look, appOf, platform, seen: read, batch } = this.deps
    const open = await this.open()
    const owners = new Map<string, Promise<GrantedApp | null>>()
    const apps: GrantedApp[] = []

    this.before ??= open
    for (const action of actions) {
      const shown = open.find(
        ({ pid, window_id }) => pid === action.pid && window_id === action.window_id,
      )
      const key = windowKey(action.pid, action.window_id)
      const owner = owners.get(key) ?? appOf(action.pid, action.window_id)

      owners.set(key, owner)
      const known = shown && (await owner)

      if (!known) return { refusal: GONE }
      const grant = JSON.stringify(known.grant)

      if ((this.apps.get(key) ?? grant) !== grant) return { refusal: GONE }
      this.apps.set(key, grant)
      const place: Place = { ...known.app, pid: action.pid, title: shown.title ?? '' }
      let seen = this.wholes.get(key) ?? read.get(key)

      if (seen && !this.wholes.has(key) && needsWholeWindow(action, seen)) {
        seen = await wholeWindow(look, action, seen, platform)
        this.wholes.set(key, seen)
      }
      const refusal = actionRefusal(action, place, seen, {
        front: inFront(action, batch),
        platform,
      })

      if (refusal) return { refusal }
      apps.push(known)
    }

    return { apps }
  }

  /** Whether the app has the windows it had before the call. */
  async still({ pid }: Action): Promise<boolean> {
    const ids = (list: Open[]) =>
      list
        .filter((window) => window.pid === pid)
        .map(({ window_id }) => window_id)
        .toSorted((a, b) => a - b)
        .join(' ')

    return ids(await this.open()) === ids(this.before ?? [])
  }

  /** Reads the window, which a busy app only answers once it is done, and looks at its windows again. */
  async answers(action: Action): Promise<boolean> {
    const { pid, window_id } = action
    const read = await this.deps.look('get_window_state', { pid, window_id, ...WHOLE_READ })

    // The driver reads a frozen window as an empty one, and not as an error.
    return !read.isError && rows(read, 'elements').length > 0 && (await this.still(action))
  }

  /** The field an action names, as it was read and as it is now, found by what it says it is. */
  async field(action: Action): Promise<{ before: SeenElement; now: SeenElement } | undefined> {
    const { pid, window_id, token } = action
    const before = this.deps.seen.get(windowKey(pid, window_id))?.elements.get(token ?? '')

    if (!before) return undefined
    const look = await this.deps.look('get_window_state', { pid, window_id, ...WHOLE_READ })

    if (look.isError) return undefined
    const same = rows<SeenElement>(look, 'elements').filter(
      ({ role, label, title }) =>
        role === before.role && label === before.label && title === before.title,
    )
    const [now] =
      same.length > 1
        ? same.filter(({ element_index }) => element_index === before.element_index)
        : same

    return now && now.is_password !== true ? { before, now } : undefined
  }

  private async open(): Promise<Open[]> {
    return rows<Open>(await this.deps.look('list_windows', {}), 'windows')
  }
}
