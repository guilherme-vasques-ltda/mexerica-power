import { setTimeout as delay } from 'node:timers/promises'

import { MEXERICA_ENGINE_ENABLED } from '../../src/mexerica/availability.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { createDeviceAgent, removeDeviceAgent } from '../atlas/boxes.ts'
import { listRuntimeInstances } from '../atlas/runtime-instances.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import {
  commitLocalAgent,
  discardLocalAgent,
  engineCatalog,
  engineIssue,
  getLocalRuntimeState,
  setLocalCustomProvider,
} from '../main/local-runtime/index.ts'
import { offeredModel } from '../main/mexerica/ai-gateway-config.ts'
import { isCompatibleConnection } from '../main/mexerica/compatible-connection.ts'
import { unavailable } from '../main/mexerica/engine/bindings.ts'

import { engineWindow } from './app-window.ts'
import { readLinks, writeLinks } from './connect-ai.ts'
import { capable, withWorkspaceCapability } from './engine-capabilities.ts'
import { confirmedVps } from './vps-engine.ts'

import type { EngineSetup, EngineSwitch } from '../../src/mexerica/engine/contract'
import type { SignedIn } from '../account-request.ts'
import type { IpcMainInvokeEvent } from 'electron'

function check(event: IpcMainInvokeEvent) {
  if (!engineWindow(event)) throw unavailable()
}
const id = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,200}$/u.test(value)

async function installed(
  account: SignedIn,
  team: string,
  runtimeId: string,
  source?: string,
  externalId?: string,
) {
  if (!id(team) || !id(runtimeId)) throw unavailable()
  const waits = [0, 150, 300, 600, 1200, 2400]

  // A new installation also needs time for its first signed-in report to reach the server.
  if (externalId) waits.push(...Array.from({ length: 15 }, () => 4000))
  for (const wait of waits) {
    if (wait) await delay(wait, undefined, { signal: account.signal })
    stillCurrent(account)
    const catalog = await listRuntimeInstances(team)
    const entry = catalog.find((row) => row.id === runtimeId)
    const external = externalId ? catalog.find((row) => row.id === externalId) : undefined

    stillCurrent(account)
    if (
      externalId &&
      (external?.provider !== 'opencode' ||
        external.status !== 'active' ||
        !external.local?.online ||
        external.local.signedIn !== true ||
        external.local.ownerUserId !== account.userId ||
        external.local.deviceId !== entry?.local?.deviceId ||
        external.local.instanceId !== source)
    )
      continue
    if (
      entry?.local?.online &&
      entry.local.signedIn === true &&
      entry.local.engine?.origin === 'embedded' &&
      entry.local.ownerUserId === account.userId &&
      (!source || entry.local.engine.sourceInstanceId === source)
    )
      return entry
  }
  throw unavailable()
}

async function setup(event: IpcMainInvokeEvent, team: string, setup: EngineSetup) {
  check(event)
  const account = await agentAccount()

  if (!id(team) || !engineCatalog || !(await capable(account))) throw unavailable()
  const model =
    setup.card === 'mexerica' ? await offeredModel(account, setup.model) : setup.value?.models[0]

  if (!model) throw unavailable()
  stillCurrent(account)
  const entry = await engineCatalog.connect(setup, model)

  stillCurrent(account)
  await installed(account, team, entry.runtimeId)

  return entry
}

// Borrow only an actual connection on this device. A manual or free model never opts in.
async function borrow(account: SignedIn, team: string, source: string, model?: string) {
  if (!engineCatalog || !id(team) || !id(source)) throw unavailable()
  const device = readDeviceIdentity().deviceId

  if (!account.userId) throw unavailable()
  const prefix = `local_${account.userId}_${device}_opencode`
  const card = readLinks().find(
    (row) => row.runtimeId === source && source === `${prefix}_${row.instanceId}`,
  )
  const entry = card ? getLocalRuntimeState().instanceProviders?.[card.instanceId] : undefined
  const saved = isCompatibleConnection(entry) ? entry : undefined
  const managed = model?.startsWith('mexerica-ai/') && !card

  if (!card && !managed) return null
  const instance = source === prefix ? 'default' : source.slice(prefix.length + 1)

  if (!instance || (source !== prefix && source !== `${prefix}_${instance}`)) return null
  const selected = managed
    ? model?.slice('mexerica-ai/'.length)
    : model?.replace(/^nuphos-custom\//u, '') || saved?.models[0]

  if (!selected || (!managed && !saved?.models.includes(selected))) return null
  const value = engineCatalog
    .current()
    ?.profiles.find((p) => p.sourceInstanceId === instance && p.model === selected && p.ready)
  const profile =
    value ??
    (await engineCatalog.connect(
      { card: card?.card ?? 'mexerica', label: saved?.name || 'Mexerica Engine' },
      selected,
      instance,
    ))

  stillCurrent(account)

  return installed(account, team, profile.runtimeId, instance)
}

async function engineForNewBot(
  event: IpcMainInvokeEvent,
  team: string,
  source: string,
  model?: string,
) {
  if (!MEXERICA_ENGINE_ENABLED) return null
  check(event)
  if (!id(source) || !id(team)) return null
  const embedded = source.includes('_mexerica-engine_')

  if (!embedded && !engineCatalog) return null
  const account = await agentAccount()

  if (!(await capable(account))) return null
  if (embedded) {
    if (!source.startsWith(`local_${account.userId}_${readDeviceIdentity().deviceId}_`))
      return confirmedVps(account, team, source, model)
    if (!engineCatalog) throw unavailable()
    const state = engineCatalog.current() ?? (await engineCatalog.refresh())

    if (
      !state.profiles.some(
        (row) => row.runtimeId === source && row.ready && (!model || row.model === model),
      )
    )
      throw unavailable()

    return installed(account, team, source)
  }

  return borrow(account, team, source, model)
}

async function installExternal(account: SignedIn, team: string, from: string) {
  const profile = engineCatalog?.current()?.profiles.find((row) => row.runtimeId === from)
  const { userId } = account

  if (!profile || !engineCatalog || !userId) throw unavailable()
  const device = readDeviceIdentity().deviceId
  const target = (source: string) => `local_${userId}_${device}_opencode_${source}`
  const added: { created?: string; linked?: boolean } = {}

  try {
    const source = await engineCatalog.share(
      profile.instanceId,
      async (row, settings) => {
        stillCurrent(account)
        const agent = await createDeviceAgent(device, team, 'opencode', row.label)

        stillCurrent(account)
        if (!id(agent.instanceId) || agent.runtimeId !== target(agent.instanceId))
          throw unavailable()
        added.created = agent.instanceId
        // Saving a card commits the pending instance. Managed connections have no card to save.
        if (settings) await setLocalCustomProvider('opencode', settings, agent.instanceId)
        else await commitLocalAgent(agent.instanceId)
        stillCurrent(account)

        return agent.instanceId
      },
      async (instanceId) => {
        const runtimeId = target(instanceId)

        await installed(account, team, from, instanceId, runtimeId)
        stillCurrent(account)
        if (profile.kind === 'card') {
          writeLinks([...readLinks(), { instanceId, runtimeId, card: profile.card }])
          added.linked = true
        }
      },
    )

    return target(source)
  } catch {
    stillCurrent(account)
    const { created, linked } = added

    if (created) {
      try {
        if (linked) writeLinks(readLinks().filter((link) => link.instanceId !== created))
      } finally {
        try {
          await removeDeviceAgent(device, team, created, true)
        } catch {
          stillCurrent(account)
          await discardLocalAgent(created)
        }
      }
    }
    throw new Error('OpenCode setup failed.')
  }
}

async function change(event: IpcMainInvokeEvent, input: EngineSwitch) {
  check(event)
  const { teamId, sessionId, fromRuntimeId, runtimeId, model } = input

  if (!id(teamId) || !id(sessionId) || !id(fromRuntimeId) || !id(runtimeId)) throw unavailable()
  const account = await agentAccount()

  if ((!engineCatalog && input.recover !== true) || !(await capable(account, input.recover)))
    throw unavailable()
  if (
    input.recover &&
    (!fromRuntimeId.includes('_mexerica-engine_') || !runtimeId.startsWith('local_'))
  )
    throw unavailable()
  let target = runtimeId

  if (target === 'embedded') {
    const selected = await borrow(account, teamId, fromRuntimeId, model)

    if (!selected) throw unavailable()
    target = selected.id
  }
  if (target === 'external') target = await installExternal(account, teamId, fromRuntimeId)
  stillCurrent(account)

  return callJson(
    'POST',
    `/agent/bots/${encodeURIComponent(sessionId)}/engine`,
    {
      teamId,
      fromRuntimeId,
      runtimeId: target,
      ...(input.recover === true ? { recover: true } : {}),
    },
    undefined,
    account,
  )
}

export const engineChannels = {
  'agent:engineEnabled': async (event: IpcMainInvokeEvent) => {
    if (!MEXERICA_ENGINE_ENABLED) return false
    check(event)

    return agentAccount()
      .then((account) => capable(account))
      .catch(() => false)
  },
  'agent:engineDefault': engineForNewBot,
  'agent:engineOffer': async (event: IpcMainInvokeEvent) => {
    if (!MEXERICA_ENGINE_ENABLED || (!engineCatalog && !engineIssue)) return null
    check(event)
    const account = await agentAccount()

    if (!(await capable(account))) return null
    if (!engineCatalog) return engineIssue ?? null
    const state = engineCatalog.current() ?? (await engineCatalog.refresh())

    stillCurrent(account)

    return withWorkspaceCapability(state, account)
  },
  'agent:engineConnect': setup,
  'agent:engineRemove': async (event: IpcMainInvokeEvent, instanceId: string) => {
    check(event)
    if (!engineCatalog || !id(instanceId) || !(await capable(await agentAccount())))
      throw unavailable()
    await engineCatalog.remove(instanceId)
  },
  'agent:engineChange': change,
}
