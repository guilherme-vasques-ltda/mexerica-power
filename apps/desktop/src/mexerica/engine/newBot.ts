import { t } from '../../i18n/index.ts'
import { agentTier, usable } from '../../lib/agentName.ts'

import { availableRemoteEngine, remoteEngine } from './vps.ts'

import type { ThisComputer } from '../../lib/agentName.ts'
import type { RuntimeInstance } from '../../types/runtime.ts'

const ENGINE = 'mexerica-engine'

function ownComputer(row: RuntimeInstance, owner: ThisComputer) {
  return (
    row.kind === 'local' &&
    !row.local?.shared &&
    !row.local?.box &&
    agentTier(row, owner) === 'local'
  )
}

/** An engine profile is a Bot connection, never a generic task runtime. A saved
 * profile may still be registering, so never substitute another account for it. */
export function creationRuntimes(
  catalog: RuntimeInstance[],
  owner: ThisComputer,
  bot: boolean,
  saved?: string,
) {
  const pinned =
    Boolean(saved?.includes('_mexerica-engine_')) ||
    catalog.some((row) => row.id === saved && row.provider === ENGINE)
  const options = catalog.filter((row) => {
    if (row.provider !== ENGINE) return !bot || !pinned
    const engine = row.local?.engine

    if (remoteEngine(row)) return bot && availableRemoteEngine(row, owner?.userId)

    return (
      bot &&
      engine?.origin === 'embedded' &&
      ownComputer(row, owner) &&
      (saved ? row.id === saved : !engine.sourceInstanceId)
    )
  })

  // Tasks can still pick another runtime explicitly.
  // A VPS is picked separately for each Bot. Never infer consent from an earlier choice.
  const candidates = options.filter((row) => !remoteEngine(row))

  return { options, candidates: pinned && !bot ? [] : candidates }
}

const resolveDefault = (teamId: string, sourceId: string, model?: string) =>
  window.api.engineDefault(teamId, sourceId, model)

/** Only the host knows whether the exact model belongs to a connected API card
 * or a managed connection, and whether both sides support the installed build. */
export async function newBotBinding(
  teamId: string,
  source: RuntimeInstance,
  owner: ThisComputer,
  model?: string,
  resolve = resolveDefault,
) {
  if (remoteEngine(source)) {
    if (
      !availableRemoteEngine(source, owner?.userId) ||
      !model ||
      model !== source.local?.engine?.model
    )
      throw new Error(t('Engine unavailable'))
    const target = await resolve(teamId, source.id, model)

    if (
      target?.id !== source.id ||
      !availableRemoteEngine(target, owner?.userId) ||
      target.local?.engine?.box !== source.local.engine.box ||
      target.local?.engine?.model !== model ||
      target.local.engine.kind !== source.local.engine.kind
    )
      throw new Error(t('Engine unavailable'))

    return binding(target)
  }
  const direct = source.provider === ENGINE
  const cardCandidate =
    source.provider === 'opencode' &&
    source.local?.engine?.origin === 'external' &&
    ownComputer(source, owner)
  const target = direct || cardCandidate ? await resolve(teamId, source.id, model) : null

  if (!target && !direct) return binding(source)

  return checkedBinding(target, source, owner)
}

function checkedBinding(
  target: RuntimeInstance | null,
  source: RuntimeInstance,
  owner: ThisComputer,
) {
  if (
    target?.provider !== ENGINE ||
    target.local?.engine?.origin !== 'embedded' ||
    remoteEngine(target) ||
    !ownComputer(target, owner) ||
    !target.local.online ||
    !target.local.signedIn ||
    target.deletion ||
    !usable(target)
  ) {
    throw new Error(t('Engine unavailable'))
  }
  const matches =
    source.provider === ENGINE
      ? target.id === source.id
      : target.local.engine.sourceInstanceId === (source.local?.instanceId ?? 'default')

  if (!matches) throw new Error(t('Engine unavailable'))

  return binding(target)
}

export function binding(runtime: RuntimeInstance) {
  return { runtimeId: runtime.id, agentRuntime: runtime.provider, runtimeLabel: runtime.label }
}
