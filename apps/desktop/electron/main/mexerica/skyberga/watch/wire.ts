// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { watchCopy } from '../../../../../../../packages/skyberga/src/watch-copy.ts'
import { openNotice } from '../../../../mexerica/notice-gate.ts'
import { activeLocaleCode } from '../../../i18n.ts'
import { createWatchHost } from './host.ts'
import type { createDesktopSession } from '../desktop-session.ts'
import type { createIdleStop } from '../idle-stop.ts'
import { app } from 'electron'

export function wireWatch(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  away: () => boolean,
  idle: ReturnType<typeof createIdleStop>,
  changed: () => void,
) {
  if (process.platform !== 'darwin') return null
  const enabled = () => core.prefs.windowWatch(core.account())
  const watch = createWatchHost(
    core,
    () =>
      enabled() && !away() && core.connected() && core.values().enabled && Boolean(core.active()),
    () => {
      idle.watching(watch.active())
      changed()
    },
    (frame) =>
      openNotice('computer', {
        title: 'Skyberga',
        body: watchCopy(activeLocaleCode())[frame.phase],
      })?.show(),
  )
  const closing = () => {
    if (watch.active()) {
      openNotice('computer', {
        title: 'Skyberga',
        body: watchCopy(activeLocaleCode()).stopped,
      })?.show()
      watch.clear()
    }
  }

  app.on('before-quit', closing)

  return {
    ...watch,
    settings: () => ({ windowWatch: enabled() }),
    setting(next: boolean) {
      core.prefs.windowWatch(core.account(), next)
      if (!next) watch.clear()
    },
    dispose: () => app.off('before-quit', closing),
  }
}
