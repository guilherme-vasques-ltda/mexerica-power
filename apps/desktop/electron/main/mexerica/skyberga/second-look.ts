// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A browser may not name its page the first time it is asked, and a page nobody can name is refused
// as a protected one. Nothing was sent then, so the command is tried once more.
import { isBrowserApp } from '../../../mexerica/own-desktop.ts'
import { sameSurface } from './surface-policy.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { QuickRunResult } from './quick-runner-types.ts'

type Core = Pick<NonNullable<ReturnType<typeof createDesktopSession>>, 'driver'>

const WAKES_MS = 400

export async function secondLook(
  core: Core,
  run: () => Promise<QuickRunResult>,
  wakesMs = WAKES_MS,
): Promise<QuickRunResult> {
  const first = await run()

  if (!first.handled || first.ok || first.error !== 'quick_protected_app') return first
  const front = core.driver.surface()

  if (!front || !isBrowserApp({ bundleId: front.bundleId, name: front.appName })) return first
  await new Promise((resolve) => setTimeout(resolve, wakesMs))
  const now = core.driver.surface()

  // The command was about the window of that moment, never about one that took its place.
  return now && sameSurface(front, now) ? run() : first
}
