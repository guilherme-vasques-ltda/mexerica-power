// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { desktopApps } from './windows-apps.ts'

type Apps = Pick<ReturnType<typeof desktopApps>, 'resolve' | 'running'>

/** Whether the browser that opens addresses is closed. False when nobody can tell. */
export function browserClosed(apps: Apps, browserName: () => Promise<string>) {
  let known: { name: string; app: Awaited<ReturnType<Apps['resolve']>> } | undefined

  return async () => {
    try {
      const name = await browserName()

      if (known?.name !== name) known = { name, app: await apps.resolve(name) }
      const { app } = known

      return app !== null && app !== 'ambiguous' && !(await apps.running(app))
    } catch {
      return false
    }
  }
}

export const defaultBrowserClosed = (root: string) =>
  browserClosed(
    desktopApps(root, () => []),
    async () =>
      (await (await import('electron')).app.getApplicationInfoForProtocol('https://')).name,
  )
