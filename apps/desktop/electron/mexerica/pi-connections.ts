// The Connect your AI channels for the connections Pi keeps (main/mexerica/pi-connections.ts).
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { app } from 'electron'

import { piAgentRoot } from '../../../runtime/image/mexerica/pi-connections.mjs'
import { signedIn, stillCurrent } from '../account-request.ts'
import { AtlasHttpError, callJson } from '../agent/http.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import {
  adoptLocalAgent,
  engineCatalog,
  getLocalRuntimeState,
  piSwitch,
  restartOwnAgents,
} from '../main/local-runtime/index.ts'
import { piConnections } from '../main/mexerica/pi-connections.ts'
import { piGoogleAccess } from '../main/mexerica/pi-google-access.ts'
import { piHome } from '../main/mexerica/pi-pair.ts'

import { appWindow } from './app-window.ts'

import type { SignedIn } from '../account-request.ts'
import type {
  EngineMove,
  EngineMoveRequest,
  PiConnections,
  PiSetup,
} from '../../shared/mexerica/pi-connections.ts'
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
  const { available, cli, online } = state.agents.pi
  const home = piHome(path.join(app.getPath('userData'), 'local-runtime'), userId)
  const connections = piConnections(home, async () => {
    // Adopting lists the agent and starts it again; with no login left it only starts again.
    if (connections.list().some(({ ready }) => ready)) await adoptLocalAgent('pi')
    else await restartOwnAgents(['pi'])
    // Its report says which of the built-in AI's connections Pi has too.
    await engineCatalog?.refresh().catch(() => {})
  })

  return {
    account,
    connections,
    home,
    online,
    // Nothing new goes to it until the server says so; what is there stays in sight.
    runtimeId:
      piSwitch.on() && available && cli?.installed
        ? `local_${userId}_${readDeviceIdentity().deviceId}_pi`
        : null,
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

type Offer = Omit<EngineMove, 'ready'> & {
  ready: boolean
  fromRuntimeId: string
  runtimeId: string
  models?: string[]
}

const ID = /^[\w-]{1,200}$/u
const route = ({ sessionId, teamId }: EngineMoveRequest) => {
  if (!ID.test(sessionId) || !ID.test(teamId)) throw new Error('Invalid request.')

  return `/agent/bots/${encodeURIComponent(sessionId)}/engine?teamId=${encodeURIComponent(teamId)}`
}

const offered = async (account: SignedIn, request: EngineMoveRequest) =>
  (await callJson<{ move: Offer | null }>('GET', route(request), undefined, undefined, account))
    .move

/** The built-in AI's connection an Agent leaves, when it is one this computer can copy to Pi. */
function copiedHere({ to, ownKey, fromRuntimeId }: Offer, pi: string | null) {
  const prefix = pi?.replace(/_pi$/u, '_mexerica-engine_')

  return to === 'pi' && ownKey && prefix && fromRuntimeId.startsWith(prefix)
    ? fromRuntimeId.slice(prefix.length)
    : undefined
}

// A copied connection reaches the server with the computer's next report.
const REPORTED_LATER = new Set(['engine_key_not_in_pi', 'engine_unavailable', 'model_not_offered'])
const WAITS = [500, 1000, 2000, 3000, 5000, 8000, 10_000]

async function moveAgent(
  account: SignedIn,
  request: EngineMoveRequest,
  { fromRuntimeId, runtimeId }: Offer,
  waits: number[],
) {
  const body = { teamId: request.teamId, fromRuntimeId, runtimeId }

  for (const wait of [...waits, undefined])
    try {
      return await callJson<{ runtimeId: string }>('POST', route(request), body, undefined, account)
    } catch (error) {
      const later = error instanceof AtlasHttpError && REPORTED_LATER.has(error.code ?? '')

      if (wait === undefined || !later) throw error
      await delay(wait, undefined, { signal: account.signal })
      stillCurrent(account)
    }
  throw new Error('Invalid request.')
}

export const piConnectionChannels = {
  'agent:engineMove': async (
    event: IpcMainInvokeEvent,
    request: EngineMoveRequest,
  ): Promise<EngineMove | null> => {
    const { account, runtimeId } = await open(event)
    const offer = await offered(account, request)

    stillCurrent(account)
    if (!offer) return null
    const { to, ownKey, publicSearch, unfinished } = offer
    const ready = offer.ready || Boolean(copiedHere(offer, runtimeId))

    // Without what Pi needs there is nothing to offer; the way back stays in sight.
    if (to === 'pi' && !ready) return null

    return {
      to,
      ready,
      ...(ownKey && { ownKey }),
      ...(publicSearch && { publicSearch }),
      ...(unfinished && { unfinished }),
    }
  },
  'agent:engineMoveStart': (event: IpcMainInvokeEvent, request: EngineMoveRequest) =>
    inOrder(async () => {
      const { account, connections, online, runtimeId } = await open(event)
      const offer = await offered(account, request)

      stillCurrent(account)
      if (!offer || offer.to !== request.to) throw new Error('This engine is not available.')
      const instanceId = copiedHere(offer, runtimeId)

      if (!instanceId || !engineCatalog) return moveAgent(account, request, offer, [])
      const source = await engineCatalog.copyable(instanceId)

      stillCurrent(account)
      const changed = await connections.copy(source, offer.models ?? [], account.signal)

      if (!changed && !online) await adoptLocalAgent('pi')
      if (!changed) await engineCatalog.refresh()
      stillCurrent(account)

      return moveAgent(account, request, offer, WAITS)
    }),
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
