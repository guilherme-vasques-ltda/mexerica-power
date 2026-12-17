import { showAppDialog } from '../../../app-dialog.ts'
import { authSession } from '../../../auth-session.ts'
import { t } from '../../i18n.ts'

import { workspaceCommands } from './workspace-command-host.ts'
import { commandHistory } from './workspace-history.ts'
import { terminalTestBuild } from './workspace-test-build.ts'

import type { Identity } from './profile.ts'
import type { CommandCard, CommandReport } from './workspace-command-host.ts'
import type { CommandCall } from './workspace-tools.ts'
import type { BrowserWindow } from 'electron'

type Target = {
  root: string
  directory: string
  appRoot: string
  folder: string
  chat: string
  team: string
  parent: BrowserWindow
  current: () => Identity | null
  active: () => boolean
}

function description(card: CommandCard) {
  return [
    t(
      'This command runs with your access on this computer. Git commands may run repository hooks.',
    ),
    `${t('Folder')}: ${card.root}`,
    `${t('Command')}:\n${card.command}`,
    ...(card.scriptHash ? [`SHA-256: ${card.scriptHash}`] : []),
  ].join('\n\n')
}

export function terminalForTrial(target: Target) {
  const { root, directory, appRoot, folder, team, chat, parent, current, active } = target

  return async (call: CommandCall) => {
    const identity = current()
    const account = authSession.context()

    if (
      !terminalTestBuild ||
      !identity ||
      account.userId !== identity.owner ||
      call.scope.owner !== identity.owner ||
      call.scope.device !== identity.device ||
      call.scope.team !== team ||
      call.scope.chat !== chat ||
      call.scope.folder !== folder
    )
      throw new Error('Command unavailable.')
    const { owner, device } = identity
    const signal = AbortSignal.any([call.signal, account.signal])
    const valid = () =>
      !signal.aborted && active() && !parent.isDestroyed() && authSession.context() === account
    const running = new AbortController()
    let external = call.readExternal
    const history = commandHistory(appRoot, { owner, device, team, chat })
    const report = async (event: CommandReport) => {
      await history.record(event)
      if (valid()) parent.webContents.send('agent:engineHistoryChanged')
      if (event.state === 'running') {
        void showAppDialog(
          parent,
          {
            title: t('This computer'),
            message: t('Running'),
            detail: description(event),
            confirmLabel: t('Stop'),
            cancelLabel: t('Close'),
          },
          { valid, signal: AbortSignal.any([signal, running.signal]) },
        )
          .then((cancel) => {
            if (cancel && !running.signal.aborted) event.cancel()
          })
          .catch(event.cancel)

        return
      }
      running.abort()
      if (!valid()) return
      const status =
        event.state === 'stopped' ? t('Stopped') : `${t('Status')}: ${String(event.exitCode)}`

      void showAppDialog(
        parent,
        { title: t('This computer'), message: status, detail: description(event) },
        { valid, signal },
      )
    }
    const commands = workspaceCommands({
      driverActive: () => !terminalTestBuild,
      root,
      directory,
      appRoot,
      authority: () =>
        valid()
          ? {
              scope: {
                owner,
                actor: owner,
                device,
                deviceOwner: owner,
                team,
                chat,
                folder,
                turn: call.turn,
                offerHash: call.hash,
                mode: 'automatic',
                turnOrigin: 'owner',
              },
              readExternal: external,
            }
          : null,
      recheck: call.recheck,
      approve: async (card, stop) => {
        const accepted = await showAppDialog(
          parent,
          {
            title: t('This computer'),
            message: t('Terminal'),
            detail: description(card),
            confirmLabel: t('Run'),
            cancelLabel: t('Decline'),
          },
          { valid, signal: stop },
        )

        return accepted && valid() ? { owner, hash: card.hash } : null
      },
      markExternal: () => {
        external = true
      },
      report,
      safeOutput: () => '',
    })

    return commands.run(call.command, 30000, signal, call.script)
  }
}
