// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The windows an app has open besides the one in front, by the titles the app gives them.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { confirmReason } from './confirm-policy.ts'
import { redactAxLabel } from './decision-redaction.ts'
import { norm } from './named-alike.ts'
import { showsPage } from './recipient.ts'
import { bank, normalize } from './surface-policy.ts'

import type { WindowAddress } from './safety-gate.ts'
import type { Sight } from './window-view.ts'

export type OtherWindow = WindowAddress & { title: string }

/** Whether a window is left to the person, by all that is refused of a title once it is in front. */
export const leftToPerson = (at: { appName: string; bundleId?: string; windowTitle: string }) =>
  !!confirmReason(at) || bank.test(normalize(`${at.appName} ${at.windowTitle}`))

const run = promisify(execFile)
const MOST = 12

export function otherWindows(executable: string) {
  return {
    /** Of a browser, only those that are surely not private ones. */
    async list({ appPid, windowId }: WindowAddress, browser: boolean): Promise<OtherWindow[]> {
      const ask = browser ? ['--browser-windows', String(appPid)] : ['--watch-windows']

      try {
        const { stdout } = await run(executable, ask, {
          timeout: 1000,
          maxBuffer: 64_000,
        })
        const rows = JSON.parse(stdout) as (WindowAddress & { windowTitle: string })[]

        return rows
          .filter((row) => row.appPid === appPid && row.windowId !== windowId)
          .map((row) => ({ appPid, windowId: row.windowId, title: row.windowTitle }))
      } catch {
        return []
      }
    },
    raise: ({ appPid, windowId }: WindowAddress) =>
      run(executable, ['--raise', String(appPid), String(windowId)], { timeout: 2000 }).then(
        () => true,
        () => false,
      ),
  }
}

/**
 * The other windows of a browser by their place, the second being the one right behind: their titles
 * are pages nobody asked about. A place is good only until another window comes to the front.
 */
const placed = (at: number) => `window ${String(at + 2)}`

/** The other window at this place of a browser. One left to the person has no place. */
export const windowAt = (
  { appName, bundleId }: { appName: string; bundleId?: string },
  windows: readonly OtherWindow[],
  wanted: string,
) =>
  windows
    .filter(({ title }) => !leftToPerson({ appName, bundleId, windowTitle: title }))
    .find((_, at) => placed(at) === norm(wanted))

/**
 * The screen with the titles of the other windows of its app, or only how many a browser has. One
 * that would be left to the person is not told.
 */
export async function withWindows(
  { screen, window }: Pick<Sight, 'screen' | 'window'>,
  list?: ReturnType<typeof otherWindows>['list'],
): Promise<Sight['screen']> {
  const { bundleId } = window
  const browser = showsPage({ appName: screen.app, bundleId })

  if (!list) return screen
  const others = (await list(window, browser)).filter(
    ({ title }) => !leftToPerson({ appName: screen.app, bundleId, windowTitle: title }),
  )
  const windows = browser
    ? others.map((_, at) => placed(at))
    : others
        // A notice over a window goes by the title of that window, which is no other one.
        .filter(({ title }) => norm(title) !== norm(screen.title))
        .flatMap(({ title }) => redactAxLabel(title) || [])

  return windows.length ? { ...screen, windows: windows.slice(0, MOST) } : screen
}

/** Those with this title, as the app or as the Agent knows it. */
export const titled = (windows: readonly OtherWindow[], wanted: string) =>
  windows.filter(({ title }) =>
    [title, redactAxLabel(title)].some((one) => norm(one) === norm(wanted)),
  )
