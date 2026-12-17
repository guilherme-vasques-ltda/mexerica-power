import path from 'node:path'

import { approveResource } from './resource-dialog.ts'
import { screenBuild } from './screen-pins.ts'
import { terminalForTrial } from './workspace-command-dialog.ts'
import { workspaceDialogs } from './workspace-dialog.ts'
import { desktopEditor } from './workspace-edit-host.ts'
import { isWorkspaceEditPathAllowed } from './workspace-edit-policy.ts'
import { commandHistory } from './workspace-history.ts'
import { workspaceLinks } from './workspace-links.ts'
import { resourceTestBuild, terminalTestBuild, workspaceTestBuild } from './workspace-test-build.ts'
import { workspaceUndoStore } from './workspace-undo.ts'

import type { Identity } from './profile.ts'
import type { ScreenInput } from './screen-tools.ts'
import type { WorkspaceTarget } from './workspace-links.ts'
import type { EditCall } from './workspace-tools.ts'
import type { BrowserWindow } from 'electron'

const denied = () => new Error('Workspace unavailable.')

export function createWorkspaceTrial(
  appRoot: string,
  resources: string,
  current: () => Identity | null,
) {
  const directory = path.join(resources, 'mexerica-workspace')
  const links = workspaceLinks(appRoot, current)
  const parents = new Map<string, BrowserWindow>()
  const housekeeping = workspaceUndoStore(appRoot, 'maintenance', 'all', 'all')
  const prune = () => void housekeeping.prune().catch(() => {})

  prune()
  setInterval(prune, 3600000).unref()

  function resolve(instance: string, team: string, chat: string) {
    const selection = links.resolve(instance, team, chat)

    if (!selection) return
    const parent = parents.get(selection.folder)

    if (!parent || parent.isDestroyed()) return
    const { root, folder, version } = selection
    const active = () =>
      !parent.isDestroyed() && links.resolve(instance, team, chat)?.folder === folder

    if (version === 5) {
      if (!screenBuild) throw denied()

      return {
        root,
        folder,
        screen: async (input: ScreenInput) => {
          const { screenTrial } = await import('./screen-trial.ts')

          return screenTrial(directory, appRoot, parent, active)(input)
        },
      }
    }
    if (screenBuild) throw denied()
    const change = async (call: EditCall) => {
      const identity = current()

      if (!identity || !active()) throw denied()
      const { owner, device } = identity
      const dialogs = workspaceDialogs(parent, owner, active)
      let summary: ReturnType<typeof dialogs.summarize> | undefined
      const authority = () =>
        active() && !call.signal.aborted
          ? {
              owner,
              actor: owner,
              team,
              chat,
              device,
              deviceOwner: owner,
              folder,
              turn: call.turn,
              offerHash: call.hash,
              mode: 'automatic' as const,
              turnOrigin: 'owner' as const,
            }
          : null
      let requestId = ''
      const editor = desktopEditor({
        driverActive: () => !workspaceTestBuild,
        appRoot,
        root,
        directory,
        authority,
        classify: (file) => (isWorkspaceEditPathAllowed(file) ? 'safe-to-display' : 'private'),
        approve: dialogs.approve,
        summarize: (result) => {
          requestId = result.requestId
          summary = dialogs.summarize(result)
        },
      })

      await editor.change(call)
      if (await summary) {
        await call.recheck()
        await editor.undo(requestId, call.signal)
        throw denied()
      }
    }

    return {
      root,
      folder,
      ...((version === 2 || version === 3) && { change }),
      ...(version === 4 &&
        resourceTestBuild && {
          approveResource: approveResource({ directory, root, parent, active, current }),
        }),
      ...((version === 3 || (version === 4 && resourceTestBuild)) &&
        terminalTestBuild && {
          command: terminalForTrial({
            root,
            directory,
            appRoot,
            folder,
            team,
            chat,
            current,
            parent,
            active,
          }),
        }),
    }
  }

  return {
    resolve,
    history(team: string, chat: string) {
      const identity = current()

      if (
        !terminalTestBuild ||
        !identity ||
        ![team, chat].every((value) => typeof value === 'string' && /^[\w-]{1,200}$/u.test(value))
      )
        throw denied()

      return commandHistory(appRoot, { owner: identity.owner, device: identity.device, team, chat })
    },
    clear: links.clear,
    reset() {
      links.reset()
      parents.clear()
    },
    async prepare(
      target: WorkspaceTarget,
      root: string,
      version: 1 | 2 | 3 | 4 | 5,
      parent: BrowserWindow,
    ) {
      const choice = await links.prepare(target, root, version)

      return {
        folder: choice.folder,
        commit(response: unknown) {
          if (parent.isDestroyed()) throw denied()
          choice.commit(response)
          parents.set(choice.folder, parent)
          parent.once('closed', () => parents.delete(choice.folder))
        },
      }
    },
    async erase(owner: string, team: string, chat: string) {
      if (!owner || !team || !chat) throw denied()
      links.reset()
      parents.clear()
      await workspaceUndoStore(appRoot, owner, team, chat).eraseConversation()
    },
  }
}
