import { BrowserWindow } from 'electron'

import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { showAppDialog } from '../app-dialog.ts'
import { pickPaths } from '../main/dialogs.ts'
import { t } from '../main/i18n.ts'
import { engineCatalog, workspaceTrial } from '../main/local-runtime/index.ts'
import { unavailable } from '../main/mexerica/engine/bindings.ts'
import { screenBuild } from '../main/mexerica/engine/screen-pins.ts'
import {
  resourceTestBuild,
  terminalTestBuild,
  workspaceTestBuild,
} from '../main/mexerica/engine/workspace-test-build.ts'

import { appWindow } from './app-window.ts'
import { workspaceCapability } from './engine-capabilities.ts'

import type { WorkspaceChoice } from '../../src/mexerica/engine/contract'
import type { IpcMainInvokeEvent } from 'electron'

async function choose(event: IpcMainInvokeEvent, input: WorkspaceChoice) {
  const sender = appWindow(event)
  const parent = sender && BrowserWindow.fromWebContents(sender)

  if (!workspaceTestBuild || !workspaceTrial || !parent || !sender || !input) throw unavailable()
  const { teamId, sessionId, runtimeId, version, action } = input

  if (
    Object.keys(input).length !== 5 ||
    Boolean(screenBuild) !== (version === 5) ||
    ![teamId, sessionId, runtimeId].every(
      (id) => typeof id === 'string' && /^[\w-]{1,200}$/u.test(id),
    ) ||
    (version !== 1 &&
      version !== 2 &&
      !(terminalTestBuild && version === 3) &&
      !(resourceTestBuild && version === 4) &&
      version !== 5) ||
    (action !== 'select' && action !== 'disconnect')
  )
    throw unavailable()
  const target = { teamId, sessionId, runtimeId }
  const account = await agentAccount()
  const valid = () =>
    !account.signal.aborted &&
    !parent.isDestroyed() &&
    !sender.isDestroyed() &&
    appWindow(event) === sender &&
    Boolean(
      engineCatalog
        ?.current()
        ?.profiles.some((profile) => profile.runtimeId === runtimeId && profile.ready),
    )
  const post = (folder: string | null) =>
    callJson(
      'POST',
      `/agent/bots/${encodeURIComponent(sessionId)}/engine/workspace`,
      { teamId, runtimeId, version, folder },
      10000,
      account,
    )

  if (action === 'disconnect') {
    workspaceTrial.clear(target)
    await post(null)

    return true
  }
  const supported = await workspaceCapability(account)

  if (!supported || version > supported || !valid()) throw unavailable()
  const [root] = version === 5 ? [''] : await pickPaths(event, ['openDirectory'])

  if (!root && version !== 5) return false
  if (!valid()) throw unavailable()
  const choice = await workspaceTrial.prepare(target, root, version, parent)
  const confirmed = await showAppDialog(
    parent,
    {
      title: version === 5 ? t('Screen') : t('Choose folder'),
      message: {
        1: t('Read only'),
        2: t('Edit'),
        3: t('Terminal'),
        4: `${t('MCP servers')} · ${t('Skills')}`,
        5: 'TextEdit',
      }[version],
      detail: `${version === 5 ? t('After sending your request, switch to one disposable TextEdit document. Its text may be sent to your AI provider.') : root}\n\n${t('Using an agent sends your prompts, conversation history, uploaded images and files, and relevant results from connected tools to the providers needed to carry out your request.')}`,
      confirmLabel: t('Allow'),
      cancelLabel: t('Decline'),
    },
    { signal: account.signal, valid },
  )

  if (!confirmed) return false
  if (!valid()) throw unavailable()
  const saved = await post(choice.folder)

  stillCurrent(account)
  if (!valid()) throw unavailable()
  choice.commit(saved)

  return true
}

export const workspaceChannels = {
  'agent:engineWorkspace': choose,
  'agent:engineHistory': async (event: IpcMainInvokeEvent, team: string, chat: string) => {
    if (!terminalTestBuild || !workspaceTrial || !appWindow(event)) return null
    const account = await agentAccount()
    const rows = await workspaceTrial.history(team, chat).list()

    stillCurrent(account)
    if (!appWindow(event)) throw unavailable()

    return rows
  },
  'agent:engineStop': (event: IpcMainInvokeEvent, team: string, chat: string, id: string) => {
    if (!terminalTestBuild || !workspaceTrial || !appWindow(event) || !/^[a-f0-9]{64}$/u.test(id))
      return false

    return workspaceTrial.history(team, chat).cancel(id)
  },
}
