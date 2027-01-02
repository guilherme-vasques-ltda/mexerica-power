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
    async list({ appPid, windowId }: WindowAddress): Promise<OtherWindow[]> {
      try {
        const { stdout } = await run(executable, ['--watch-windows'], {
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
 * The screen with the titles of the other windows of its app. Those of a browser are pages nobody
 * asked about, and one that would be left to the person is not named either.
 */
export async function withWindows(
  { screen, window }: Pick<Sight, 'screen' | 'window'>,
  list?: ReturnType<typeof otherWindows>['list'],
): Promise<Sight['screen']> {
  const { bundleId } = window

  if (!list || showsPage({ appName: screen.app, bundleId })) return screen
  const windows = (await list(window))
    // A notice over a window goes by the title of that window, which is no other one.
    .filter(({ title }) => norm(title) !== norm(screen.title))
    .filter(({ title }) => !leftToPerson({ appName: screen.app, bundleId, windowTitle: title }))
    .flatMap(({ title }) => redactAxLabel(title) || [])
    .slice(0, MOST)

  return windows.length ? { ...screen, windows } : screen
}

/** Those with this title, as the app or as the Agent knows it. */
export const titled = (windows: readonly OtherWindow[], wanted: string) =>
  windows.filter(({ title }) =>
    [title, redactAxLabel(title)].some((one) => norm(one) === norm(wanted)),
  )
