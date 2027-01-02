// Pointing on a real Mac: what macOS allows, what is in front, and where the example is remembered.
import { join } from 'node:path'

import { isOwnApp } from '../../../mexerica/own-desktop.ts'
import { screenHost } from '../../local-runtime/mac-screen.ts'
import { askMacPermission, readDesktopMacPermissions } from '../../mac-permissions.ts'

import { createPointing } from './pointing.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { createSkybergaRuntime } from './runtime.ts'
import type { Sample } from './surface-look.ts'

type Options = {
  runtime: Pick<ReturnType<typeof createSkybergaRuntime>, 'controller' | 'guard' | 'checkCapture'>
  driver: { surface: () => Sample | null }
  look: (signal: AbortSignal) => Promise<Sample | null>
  ready: () => void
  live: () => SkybergaGrant | null
  dir: string
  learned: () => void
  root: string
  changed: () => void
}

export function desktopPointing({
  runtime,
  driver,
  look,
  ready,
  live,
  dir,
  learned,
  root,
  changed,
}: Options) {
  const { controller } = runtime
  const helper = screenHost(root)

  const pointing = createPointing({
    controller,
    state() {
      const grant = live()

      return grant ? controller.snapshot(grant)?.state : undefined
    },
    guard: () => runtime.guard,
    permissions: () => readDesktopMacPermissions(helper),
    ask: (permission) => void askMacPermission(permission, helper),
    surface: driver.surface,
    look,
    ready,
    own() {
      const front = driver.surface()

      return front
        ? isOwnApp({ pid: front.appPid, bundleId: front.bundleId, name: front.appName })
        : false
    },
    allowed() {
      const grant = live()

      return grant !== null && runtime.checkCapture(grant).kind === 'allowed'
    },
    seen: join(dir, 'skyberga-point-example'),
    learned,
    changed,
  })

  const enabled =
    process.platform === 'darwin' ||
    (process.platform === 'win32' && process.env.MEXERICA_SKYBERGA_POINT === '1')

  return { ...pointing, button: enabled ? pointing : undefined }
}
