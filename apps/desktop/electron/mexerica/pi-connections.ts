// The Connect your AI channels for the connections Pi keeps (main/mexerica/pi-connections.ts).
import path from 'node:path'

import { app } from 'electron'

import { piAgentRoot } from '../../../runtime/image/mexerica/pi-connections.mjs'
import { signedIn, stillCurrent } from '../account-request.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import {
  adoptLocalAgent,
  getLocalRuntimeState,
  restartOwnAgents,
} from '../main/local-runtime/index.ts'
import { piConnections } from '../main/mexerica/pi-connections.ts'
import { piGoogleAccess } from '../main/mexerica/pi-google-access.ts'

import { appWindow } from './app-window.ts'

import type { PiConnections, PiSetup } from '../../shared/mexerica/pi-connections.ts'
import type { GoogleAccessContext } from '../main/mexerica/google-access.ts'
import type { IpcMainInvokeEvent } from 'electron'

let queue: Promise<unknown> = Promise.resolve()

/** One change at a time: each reads Pi's files, then writes them whole. */
function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task)

  queue = result.catch(() => {})

  return result
}

async function open(event: IpcMainInvokeEvent) {
  if (!appWindow(event)) throw new Error('Invalid request.')
  const account = await signedIn()
  const state = getLocalRuntimeState()
  const { userId } = state

  if (!userId || userId !== account.userId) throw new Error('Sign in first.')
  const { available, cli } = state.agents.pi
  const home = path.join(app.getPath('userData'), 'local-runtime', 'users', userId, 'pi-home')
  const connections = piConnections(home, async () => {
    // Adopting lists the agent and starts it again; with no login left it only starts again.
    if (connections.list().some(({ ready }) => ready)) await adoptLocalAgent('pi')
    else await restartOwnAgents(['pi'])
  })

  return {
    account,
    connections,
    home,
    runtimeId:
      available && cli?.installed ? `local_${userId}_${readDeviceIdentity().deviceId}_pi` : null,
  }
}

/** Google's declaration for one of these connections, in turn with the other changes to its file. */
export const changePiGoogleAccess = (
  event: IpcMainInvokeEvent,
  action: 'read' | 'declare' | 'revoke',
  context: GoogleAccessContext,
  id: string,
  input: unknown,
) =>
  inOrder(async () => {
    const { home } = await open(event)

    return piGoogleAccess(piAgentRoot(home), id, context.teamId)[action](context, id, input)
  })

export const piConnectionChannels = {
  'agent:piConnections': async (event: IpcMainInvokeEvent): Promise<PiConnections> => {
    const { connections, runtimeId } = await open(event)

    return { runtimeId, connections: connections.list() }
  },
  'agent:piConnect': (event: IpcMainInvokeEvent, setup: PiSetup) =>
    inOrder(async () => {
      const { account, connections, runtimeId } = await open(event)

      if (!runtimeId) throw new Error('This computer cannot take this connection.')
      await connections.connect(setup, account.signal)
      stillCurrent(account)

      return { runtimeId }
    }),
  'agent:piConnectionRename': (event: IpcMainInvokeEvent, id: string, name: unknown) =>
    inOrder(async () => (await open(event)).connections.rename(id, name)),
  'agent:piConnectionKey': (event: IpcMainInvokeEvent, id: string, key: unknown) =>
    inOrder(async () => {
      const { account, connections } = await open(event)

      await connections.replaceKey(id, key, account.signal)
    }),
  'agent:piConnectionRemove': (event: IpcMainInvokeEvent, id: string) =>
    inOrder(async () => (await open(event)).connections.remove(id)),
}
