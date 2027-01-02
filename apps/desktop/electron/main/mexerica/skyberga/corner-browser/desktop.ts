import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BrowserWindow } from 'electron'
import { authSession } from '../../../../auth-session.ts'
import { t } from '../../../i18n.ts'
import { cornerCommand } from './commands.ts'
import { SKYBERGA_CORNER_SEND_ENABLED } from './send/availability.ts'
import type { QuickRunResult } from '../quick-runner-types.ts'
import type { openCornerSession } from './session.ts'

type Corner = NonNullable<Awaited<ReturnType<typeof openCornerSession>>>
type Options = {
  partition: string
  setting: (enabled?: boolean) => boolean
  allowed: () => boolean
  source: () => BrowserWindow | undefined
}

const ok = { handled: true, ok: true, intent: 'open_url' } as const
const refused = {
  handled: true,
  ok: false,
  intent: 'open_url',
  error: 'quick_not_allowed',
} as const
const clearProfile = async (scope: { account: string; server: string }) =>
  (await import('./cookie-profile.ts')).eraseCornerProfile(scope)

export function startCornerBrowser(options: Options) {
  let active: Corner | null = null
  let pending: AbortController | undefined
  const loginSites = new Set<string>()
  const close = () => {
    pending?.abort()
    active?.close()
    active = null
  }
  const off = authSession.subscribe((next, previous) => {
    close()
    loginSites.clear()
    if (
      previous.userId &&
      (!next.token || next.userId !== previous.userId || next.api !== previous.api)
    ) {
      void clearProfile({ account: previous.userId, server: previous.api }).catch(() => undefined)
    }
  })

  return {
    close,
    settings: () => (process.platform === 'darwin' ? { cornerBrowser: options.setting() } : {}),
    setSetting(enabled: boolean) {
      if (process.platform !== 'darwin') return
      if (!enabled) close()
      options.setting(enabled)
    },
    dispose() {
      close()
      off()
    },
    control(action: string) {
      if (!active || active.closed.aborted) return false
      if (action === 'pause') active.pause()
      else if (action === 'stop' || action === 'cancel') close()
      else return false

      return true
    },
    async request(text: string): Promise<QuickRunResult | null> {
      const command = cornerCommand(text, SKYBERGA_CORNER_SEND_ENABLED)

      if (!command) return null
      if (process.platform !== 'darwin') return refused
      if (command.kind !== 'clear' && !options.setting())
        return { ...refused, error: 'quick_corner_disabled' }
      if (!options.allowed()) return refused
      const { signal, token, userId, api } = authSession.context()

      if (!token || !userId || signal.aborted) return refused
      const scope = { account: userId, server: api }

      try {
        if (command.kind === 'clear') {
          const win = options.source()

          if (!win || win.isDestroyed() || !win.isVisible()) return refused
          const { showAppDialog } = await import('../../../../app-dialog.ts')

          if (
            !(await showAppDialog(win, {
              title: t('Corner browser'),
              message: t('Clear'),
              confirmLabel: t('Clear'),
            })) ||
            signal.aborted
          )
            return refused
          pending?.abort()
          if (active) await active.clear()
          else await clearProfile(scope)
          loginSites.clear()
          active = null

          return ok
        }
        if (command.kind === 'open') {
          close()
          const attempt = new AbortController()

          pending = attempt
          const { openCornerSession } = await import('./session.ts')
          const opened = await openCornerSession({
            document: 'app://./local-runtime/skyberga-corner.html',
            preload: join(dirname(fileURLToPath(import.meta.url)), 'skyberga-corner-preload.cjs'),
            partition: options.partition,
            scope,
            loginSites,
            requestedUrl: command.url,
            owner: AbortSignal.any([attempt.signal, signal]),
            stoppedText: t('I stopped'),
          })

          if (pending !== attempt || attempt.signal.aborted || signal.aborted) {
            opened?.close()

            return refused
          }
          pending = undefined
          active = opened

          return opened ? ok : refused
        }
        if (!active || active.closed.aborted) return refused
        if (command.kind === 'send') {
          const browser = active

          if (await browser.send(command.label)) return ok
          if (active === browser) browser.handoff()

          return refused
        }
        if (command.kind === 'handoff') {
          active.handoff()

          return refused
        }
        if (command.kind === 'read') {
          const browser = active
          const excerpt = await browser.read()

          if (!excerpt || active !== browser || browser.closed.aborted) return refused
          browser.done(t('The page shows: “{excerpt}”', { excerpt }))

          return ok
        }
        if (command.kind === 'fill') return (await active.control(command)) ? ok : refused
        if (command.kind === 'check')
          return (await active.control({ ...command, kind: 'check' })) ? ok : refused
        if (command.kind === 'link') {
          const browser = active
          const opened = await browser.control({ ...command, kind: 'open' })

          if (!opened && active === browser && !browser.closed.aborted) browser.handoff()

          return opened ? ok : refused
        }

        return refused
      } catch {
        return refused
      }
    },
  }
}
