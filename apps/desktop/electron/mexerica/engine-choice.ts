import { setTimeout as delay } from 'node:timers/promises'

import { BrowserWindow } from 'electron'

import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { createDeviceAgent, removeDeviceAgent } from '../atlas/boxes.ts'
import { listRuntimeInstances } from '../atlas/runtime-instances.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import {
  engineCatalog,
  getLocalRuntimeState,
  setLocalCustomProvider,
} from '../main/local-runtime/index.ts'
import { offeredModels } from '../main/mexerica/ai-gateway-config.ts'
import { unavailable } from '../main/mexerica/engine/bindings.ts'

import { readLinks, writeLinks } from './connect-ai.ts'

import type { EngineSetup, EngineSwitch } from '../../src/mexerica/engine/contract'
import type { SignedIn } from '../account-request.ts'
import type { IpcMainInvokeEvent } from 'electron'

function check(event: IpcMainInvokeEvent) {
  const frame = event.senderFrame

  if (
    !frame ||
    frame !== event.sender.mainFrame ||
    !BrowserWindow.fromWebContents(event.sender) ||
    frame.url.split(/[?#]/u)[0] !== 'app://./index.html'
  )
    throw unavailable()
}
async function capable(account: SignedIn) {
  if (!engineCatalog) return false
  const features = await callJson<{ mexericaEngine?: unknown }>(
    'GET',
    '/agent/bots/capabilities',
    undefined,
    5000,
    account,
  ).catch(() => null)

  stillCurrent(account)

  return features?.mexericaEngine === 1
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
  for (const wait of [0, 150, 300, 600, 1200, 2400]) {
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
    setup.card === 'mexerica' ? (await offeredModels(account))[0] : setup.value?.models[0]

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
  const saved = card ? getLocalRuntimeState().instanceProviders?.[card.instanceId] : undefined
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
  if (!engineCatalog) return null
  check(event)
  const account = await agentAccount()

  if (!engineCatalog || !id(source) || !(await capable(account))) return null
  if (source.includes('_mexerica-engine_')) {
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

  if (!profile || !engineCatalog || !account.userId) throw unavailable()
  const device = readDeviceIdentity().deviceId
  const source = await engineCatalog.share(profile.instanceId, async (row, settings) => {
    stillCurrent(account)
    const agent = await createDeviceAgent(device, team, 'opencode', row.label)

    stillCurrent(account)
    try {
      if (settings) {
        await setLocalCustomProvider('opencode', settings, agent.instanceId)
        stillCurrent(account)
        writeLinks([
          ...readLinks(),
          { instanceId: agent.instanceId, runtimeId: agent.runtimeId, card: row.card },
        ])
      }

      return agent.instanceId
    } catch (error) {
      if (!account.signal.aborted)
        await removeDeviceAgent(device, team, agent.instanceId).catch(() => {})
      throw error
    }
  })

  const target = `local_${account.userId}_${device}_opencode_${source}`

  await installed(account, team, from, source, target)

  return target
}

async function change(event: IpcMainInvokeEvent, input: EngineSwitch) {
  check(event)
  const { teamId, sessionId, fromRuntimeId, runtimeId, model } = input

  if (!id(teamId) || !id(sessionId) || !id(fromRuntimeId) || !id(runtimeId)) throw unavailable()
  const account = await agentAccount()

  if (!(await capable(account))) throw unavailable()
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
  'agent:engineDefault': engineForNewBot,
  'agent:engineOffer': async (event: IpcMainInvokeEvent) => {
    if (!engineCatalog) return null
    check(event)
    const account = await agentAccount()

    if (!(await capable(account))) return null
    const state = engineCatalog.current() ?? (await engineCatalog.refresh())

    stillCurrent(account)

    return state
  },
  'agent:engineConnect': setup,
  'agent:engineRemove': async (event: IpcMainInvokeEvent, instanceId: string) => {
    check(event)
    if (!engineCatalog || !id(instanceId)) throw unavailable()
    await engineCatalog.remove(instanceId)
  },
  'agent:engineChange': change,
}
