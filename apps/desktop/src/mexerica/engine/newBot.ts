import { t } from '../../i18n/index.ts'
import { agentTier, usable } from '../../lib/agentName.ts'

import { availableVps } from './vps.ts'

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
  primary: ReadonlySet<string> = new Set(),
) {
  const pinned =
    Boolean(saved?.includes('_mexerica-engine_')) ||
    catalog.some((row) => row.id === saved && row.provider === ENGINE)
  const options = catalog.filter((row) => {
    if (row.provider !== ENGINE) return true
    const engine = row.local?.engine

    if (engine?.vps) return bot && availableVps(row, owner?.userId)

    return (
      bot &&
      engine?.origin === 'embedded' &&
      ownComputer(row, owner) &&
      (row.id === saved || !engine.sourceInstanceId || primary.has(row.id))
    )
  })

  // Tasks can still pick another runtime explicitly.
  // A VPS is picked separately for each Bot. Never infer consent from an earlier choice.
  const candidates = options.filter(
    (row) =>
      !row.local?.engine?.vps && (pinned ? row.id === saved : !saved || row.provider !== ENGINE),
  )

  return { options, candidates }
}

export function preferredBotRuntimes(
  candidates: RuntimeInstance[],
  saved: string | undefined,
  owner: ThisComputer,
) {
  if (candidates.some((row) => row.id === saved && usable(row) && !row.deletion)) return candidates
  const embedded = candidates.filter(
    (row) =>
      row.provider === ENGINE &&
      ownComputer(row, owner) &&
      row.local?.online === true &&
      row.local.signedIn === true &&
      !row.deletion &&
      usable(row),
  )

  return embedded.length ? embedded : candidates
}

export function teamDefaultBotRuntime(
  candidates: RuntimeInstance[],
  presetId: string | undefined,
  primary: ReadonlySet<string> | undefined,
) {
  if (!presetId) return undefined

  return candidates.find((row) => {
    if (row.id !== presetId || row.deletion || !usable(row) || row.local?.probeError) return false
    if (row.provider !== ENGINE) return true

    return Boolean(
      primary?.has(row.id) &&
      row.local?.online === true &&
      row.local.signedIn === true &&
      row.local.engine?.kind &&
      row.local.engine.model,
    )
  })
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
  if (source.local?.engine?.vps) {
    if (!availableVps(source, owner?.userId) || !model || model !== source.local.engine.model)
      throw new Error(t('Engine unavailable'))
    const target = await resolve(teamId, source.id, model)

    if (
      target?.id !== source.id ||
      !availableVps(target, owner?.userId) ||
      target.local?.engine?.model !== model ||
      target.local.engine.kind !== source.local.engine.kind
    )
      throw new Error(t('Engine unavailable'))

    return binding(target)
  }
  if (source.provider !== ENGINE) return binding(source)

  return checkedBinding(await resolve(teamId, source.id, model), source, owner)
}

function checkedBinding(
  target: RuntimeInstance | null,
  source: RuntimeInstance,
  owner: ThisComputer,
) {
  if (
    target?.provider !== ENGINE ||
    target.local?.engine?.origin !== 'embedded' ||
    target.local.engine.vps ||
    !ownComputer(target, owner) ||
    !target.local.online ||
    !target.local.signedIn ||
    target.deletion ||
    !usable(target)
  ) {
    throw new Error(t('Engine unavailable'))
  }
  if (target.id !== source.id) throw new Error(t('Engine unavailable'))

  return binding(target)
}

export function binding(runtime: RuntimeInstance) {
  return { runtimeId: runtime.id, agentRuntime: runtime.provider, runtimeLabel: runtime.label }
}
