import { createHash } from 'node:crypto'
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { BrowserWindow } from 'electron'

import { showAppDialog } from '../../../app-dialog.ts'
import { authSession } from '../../../auth-session.ts'
import { t } from '../../i18n.ts'
import { CuaHost } from '../../local-runtime/cua-host.ts'
import { cuaDriverConfig } from '../../local-runtime/cua-stream.ts'
import { computerGate } from '../../local-runtime/mac-screen-app.ts'

import { unavailable } from './bindings.ts'
import { systemApproval } from './mac-system-approval.ts'
import { runScreen } from './screen-host.ts'
import { screenBuild } from './screen-pins.ts'

import type { ScreenWindow } from './screen-host.ts'
import type { ScreenCall, ScreenOperation } from './screen-tools.ts'

function checked(file: string, digest: string) {
  const stat = lstatSync(file)

  if (
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size > 128 * 1024 * 1024 ||
    stat.mode & 0o022 ||
    realpathSync(file) !== file ||
    createHash('sha256').update(readFileSync(file)).digest('hex') !== digest
  )
    throw unavailable()

  return () => {
    const now = lstatSync(file)

    if (
      now.dev !== stat.dev ||
      now.ino !== stat.ino ||
      now.ctimeMs !== stat.ctimeMs ||
      now.nlink !== 1
    )
      throw unavailable()
  }
}

function label(operation: ScreenOperation) {
  switch (operation.action) {
    case 'view':
      return t('Read only')
    case 'click':
      return t('Click {button}', { button: 'TextEdit' })
    case 'type':
      return t('Write')
    case 'up':
      return '↑'
    case 'down':
      return '↓'
  }
}

export function screenTrial(
  directory: string,
  appRoot: string,
  parent: BrowserWindow,
  active: () => boolean,
): ScreenCall {
  return async (input) => {
    const pins = screenBuild
    const account = authSession.context()

    if (
      !pins ||
      process.platform !== 'darwin' ||
      !account.userId ||
      account.userId !== input.owner ||
      !active()
    )
      throw unavailable()
    const signal = AbortSignal.any([input.signal, account.signal, AbortSignal.timeout(90000)])
    const gate = computerGate(path.join(appRoot, 'local-runtime'))
    const valid = () =>
      !signal.aborted && !parent.isDestroyed() && active() && authSession.context() === account
    const file = path.join(directory, 'mac-window.node')
    const verify = checked(file, pins['mac-window.node'])
    const addon = createRequire(file)(file) as { current: () => ScreenWindow | null }

    verify()

    return runScreen(
      { ...input, signal },
      {
        current: () => {
          verify()

          return addon.current()
        },
        access: (kind) => valid() && gate(kind),
        ready: async (stop) => {
          const until = AbortSignal.any([stop, AbortSignal.timeout(15000)])

          while (BrowserWindow.getFocusedWindow()) await delay(120, undefined, { signal: until })
          until.throwIfAborted()
        },
        approve: async (target, operation, hash, stop) => {
          const title = t('Screen')
          const root = `TextEdit · ${t('Window')} ${String(target.windowId)}`
          const action = label(operation)
          const detail = [
            root,
            operation.action === 'type' ? JSON.stringify(operation.text) : '',
            t('Return to the same TextEdit window after confirming.'),
            t(
              'Using an agent sends your prompts, conversation history, uploaded images and files, and relevant results from connected tools to the providers needed to carry out your request.',
            ),
          ]
            .filter(Boolean)
            .join('\n\n')

          if (
            !(await showAppDialog(
              parent,
              {
                title,
                message: action,
                detail,
                confirmLabel: t('Approve once'),
                cancelLabel: t('Decline'),
              },
              { signal: stop, valid },
            )) ||
            !valid()
          )
            throw unavailable()
          const consume = await systemApproval(
            directory,
            { kind: 'account', ownDevice: true, ownerTurn: true },
            { owner: input.owner, hash, root, action },
            stop,
            true,
          )

          if (!consume || !valid()) throw unavailable()

          return consume
        },
        driver: (validate, stop) => {
          const config = cuaDriverConfig(path.resolve(directory, '../local-runtime'), true)

          if (!config) throw unavailable()
          const verifyDriver = checked(config.command, pins['cua-driver'])
          const home = mkdtempSync(path.join(tmpdir(), 'screen-trial-'))
          const clean = () => rmSync(home, { recursive: true, force: true })
          const guard = () => {
            verifyDriver()
            validate()
          }

          try {
            guard()
            const host = new CuaHost(
              input.turn,
              config,
              clean,
              { HOME: home, TMPDIR: home, PATH: '/usr/bin:/bin' },
              guard,
            )
            const close = () => {
              void host.close()
            }

            stop.addEventListener('abort', close, { once: true })

            return {
              run: (call) => host.run(call, stop, async () => false),
              close: () => {
                stop.removeEventListener('abort', close)
                close()
              },
            }
          } catch {
            clean()
            throw unavailable()
          }
        },
      },
    )
  }
}
