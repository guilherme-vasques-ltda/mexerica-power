import { setTimeout as delay } from 'node:timers/promises'

import { MEXERICA_ENGINE_ENABLED } from '../../src/mexerica/availability.ts'
import { CONNECT_AI_PROVIDERS } from '../../src/mexerica/connect-ai/catalog.ts'
import { validModel } from '../../src/mexerica/connect-ai/checks.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { listRuntimeInstances } from '../atlas/runtime-instances.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { engineCatalog, engineIssue, getLocalRuntimeState } from '../main/local-runtime/index.ts'
import { offeredModel } from '../main/mexerica/ai-gateway-config.ts'
import { isCompatibleConnection } from '../main/mexerica/compatible-connection.ts'
import { containsProviderKey } from '../main/mexerica/compatible-provider-response.ts'
import { profileSwitchEnabled } from '../main/mexerica/engine/activation.ts'
import { unavailable } from '../main/mexerica/engine/bindings.ts'
import { providerChecks } from '../main/mexerica/engine/provider-checks.ts'

import { engineWindow } from './app-window.ts'
import { readLinks } from './connect-ai.ts'
import { capable } from './engine-capabilities.ts'
import { confirmedVps } from './vps-engine.ts'

import type { EngineSetup, EngineSwitch } from '../../src/mexerica/engine/contract'
import type { SignedIn } from '../account-request.ts'
import type { IpcMainInvokeEvent } from 'electron'

function check(event: IpcMainInvokeEvent) {
  if (!engineWindow(event)) throw unavailable()
}
const id = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,200}$/u.test(value)

async function installed(account: SignedIn, team: string, runtimeId: string, source?: string) {
  if (!id(team) || !id(runtimeId)) throw unavailable()
  const waits = [0, 150, 300, 600, 1200, 2400]

  for (const wait of waits) {
    if (wait) await delay(wait, undefined, { signal: account.signal })
    stillCurrent(account)
    const catalog = await listRuntimeInstances(team)
    const entry = catalog.find((row) => row.id === runtimeId)

    stillCurrent(account)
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
    setup.card === 'mexerica'
      ? await offeredModel(account, setup.model)
      : await verifiedCard(setup, account.signal)

  if (!model) throw unavailable()
  stillCurrent(account)
  const entry = await engineCatalog.connect(setup, model)

  stillCurrent(account)
  await installed(account, team, entry.runtimeId)

  return entry
}

async function verifiedCard({ card, label, value }: EngineSetup, signal: AbortSignal) {
  const provider = CONNECT_AI_PROVIDERS.find((row) => row.id === card)
  const key = value?.apiKey

  if (
    (!provider && card !== 'other') ||
    !value ||
    typeof key !== 'string' ||
    typeof label !== 'string' ||
    typeof value.baseUrl !== 'string' ||
    (value.type !== 'openai-chat' && value.type !== 'anthropic-messages') ||
    (provider && (value.baseUrl !== provider.baseUrl || value.type !== provider.protocol)) ||
    containsProviderKey(value.baseUrl, key) ||
    containsProviderKey(label, key) ||
    !Array.isArray(value.models) ||
    !value.models.length ||
    value.models.length > 50 ||
    value.models.some((model) => !validModel(model) || containsProviderKey(model, key))
  )
    throw unavailable()
  const result = await providerChecks(
    'key',
    { baseUrl: value.baseUrl, protocol: value.type, apiKey: key },
    signal,
  )

  if (result.status !== 'ok') throw unavailable()

  return value.models[0]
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
  if (!source.includes('_mexerica-engine_')) return null
  const account = await agentAccount()

  if (!(await capable(account))) return null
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
  if (
    target === 'external' ||
    (fromRuntimeId.includes('_mexerica-engine_') && !target.includes('_mexerica-engine_'))
  )
    throw unavailable()
  if (!input.recover && fromRuntimeId.includes('_mexerica-engine_')) {
    const direct = engineCatalog
      ?.current()
      ?.profiles.filter(
        (row) => row.primary && row.ready && row.kind === 'card' && !row.sourceInstanceId,
      )
    const from = direct?.find((row) => row.runtimeId === fromRuntimeId)
    const to = direct?.find((row) => row.runtimeId === target)

    if (!profileSwitchEnabled(account.signal) || !from || to?.card !== from.card || from === to)
      throw unavailable()
  }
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

    return profileSwitchEnabled(account.signal) ? { ...state, canSwitchProfiles: true } : state
  },
  'agent:engineConnect': setup,
  'agent:engineRemove': async (event: IpcMainInvokeEvent, instanceId: string) => {
    check(event)
    if (!engineCatalog || !id(instanceId) || !(await capable(await agentAccount())))
      throw unavailable()
    await engineCatalog.remove(instanceId)
  },
  'agent:engineRename': async (event: IpcMainInvokeEvent, instanceId: string, label: string) => {
    check(event)
    const account = await agentAccount()

    if (!engineCatalog || !id(instanceId) || !(await capable(account))) throw unavailable()
    stillCurrent(account)
    await engineCatalog.rename(instanceId, label)
    stillCurrent(account)
  },
  'agent:engineChange': change,
}
