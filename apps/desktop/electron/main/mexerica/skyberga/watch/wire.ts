// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { watchCopy } from '../../../../../../../packages/skyberga/src/watch-copy.ts'
import { activeLocaleCode } from '../../../i18n.ts'
import { createWatchHost } from './host.ts'
import type { createDesktopSession } from '../desktop-session.ts'
import type { createIdleStop } from '../idle-stop.ts'
import { app } from 'electron'

function notify(body: string) {
  void import('../../../../mexerica/notice-gate.ts')
    .then(({ openNotice }) => openNotice('computer', { title: 'Skyberga', body })?.show())
    .catch(() => {})
}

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
    (frame) => notify(watchCopy(activeLocaleCode())[frame.phase]),
  )
  const closing = () => {
    if (watch.active()) {
      notify(watchCopy(activeLocaleCode()).stopped)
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
