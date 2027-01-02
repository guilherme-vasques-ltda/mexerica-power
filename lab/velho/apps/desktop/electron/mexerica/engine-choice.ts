import { setTimeout as delay } from 'node:timers/promises'

import { BrowserWindow } from 'electron'

import { MEXERICA_ENGINE_ENABLED } from '../../src/mexerica/availability.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { showAppDialog } from '../app-dialog.ts'
import { listRuntimeInstances } from '../atlas/runtime-instances.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { t } from '../main/i18n.ts'
import { engineCatalog, engineIssue, getLocalRuntimeState } from '../main/local-runtime/index.ts'
import { offeredModel } from '../main/mexerica/ai-gateway-config.ts'
import { isCompatibleConnection } from '../main/mexerica/compatible-connection.ts'
import {
  engineCardsOff,
  offerFeatures,
  profileSwitchEnabled,
} from '../main/mexerica/engine/activation.ts'
import { unavailable } from '../main/mexerica/engine/bindings.ts'
import { verifiedCard } from '../main/mexerica/engine/provider-checks.ts'

import { engineWindow } from './app-window.ts'
import { readLinks } from './connect-ai.ts'
import { capable } from './engine-capabilities.ts'
import { engineModels } from './engine-models.ts'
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
  if (engineCardsOff(account.signal).has(setup.card)) throw unavailable()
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

const confirmingLegacy = new WeakSet<IpcMainInvokeEvent['sender']>()

async function adoptLegacy(event: IpcMainInvokeEvent, team: string, instanceId: string) {
  check(event)
  const window = BrowserWindow.fromWebContents(event.sender)

  if (
    !window ||
    !id(team) ||
    !id(instanceId) ||
    !engineCatalog ||
    confirmingLegacy.has(event.sender)
  )
    throw unavailable()
  confirmingLegacy.add(event.sender)
  try {
    const account = await agentAccount()

    if (!(await capable(account))) throw unavailable()
    const saved = await engineCatalog.legacyForApproval(instanceId)

    stillCurrent(account)
    if (!saved) throw unavailable()
    const confirmed = await showAppDialog(window, {
      title: t('Use the saved key'),
      message: t('Use this saved connection on {server}?', { server: new URL(account.api).host }),
      detail: t(
        'The key already saved on this computer is used. Existing Bots keep the AI they use now.',
      ),
      confirmLabel: t('Use the saved key'),
      cancelLabel: t('Cancel'),
    })

    if (!confirmed) return null
    check(event)
    stillCurrent(account)
    if (!(await capable(account))) throw unavailable()
    check(event)
    const profile = await engineCatalog.adoptLegacy(instanceId, saved.ref)

    stillCurrent(account)
    await installed(account, team, profile.runtimeId, instanceId)

    return profile
  } finally {
    confirmingLegacy.delete(event.sender)
  }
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
      { card: card?.card ?? 'mexerica', label: saved?.name || 'Mexerica AI' },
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
      (row) =>
        row.runtimeId === source &&
        row.ready &&
        (!model || (row.models ?? [row.model]).includes(model)),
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
      ...(fromRuntimeId.endsWith('_pi') && model ? { model } : {}),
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

    return { ...state, ...offerFeatures(account.signal) }
  },
  'agent:engineConnect': setup,
  'agent:engineAdoptLegacy': adoptLegacy,
  'agent:engineModels': engineModels,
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
