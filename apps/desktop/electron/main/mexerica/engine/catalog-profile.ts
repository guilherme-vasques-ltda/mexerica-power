import { CONNECT_AI_PROVIDERS } from '../../../../src/mexerica/connect-ai/catalog.ts'
import { t } from '../../i18n.ts'

import { isClaudeCodeSignIn } from '../claude-credential.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'

import { readBinding, unavailable } from './bindings.ts'
import { modelReportBudget } from './model-visibility.ts'
import { engineProfile, verifiedProgram } from './profile.ts'

import type { EngineCards } from './card.ts'
import type { EngineHost } from './host.ts'
import type { Identity } from './profile.ts'
import type { EngineSetup, LocalEngine, Profile } from '../../../../src/mexerica/engine/contract'
import type { KeyStore } from '../compatible-connection.ts'

const cards = new Set<string>(['other', 'mexerica', ...CONNECT_AI_PROVIDERS.map(({ id }) => id)])
const valid = (value: unknown, max = 200): value is string =>
  typeof value === 'string' &&
  Boolean(value.trim()) &&
  value.length <= max &&
  !/[\r\n]/u.test(value)

export function checked(row: Profile): Profile {
  const { instanceId, label, model, sourceInstanceId, kind, card, number, customLabel } = row

  if (
    !cards.has(card) ||
    !valid(label, 100) ||
    !valid(model) ||
    !/^engine-[a-f0-9-]{36}$/u.test(instanceId) ||
    (sourceInstanceId !== undefined &&
      !(kind === 'managed' && sourceInstanceId === 'default') &&
      !/^[a-f0-9-]{36}$/u.test(sourceInstanceId)) ||
    kind !== (card === 'mexerica' ? 'managed' : 'card') ||
    (number !== undefined &&
      (kind !== 'card' || row.primary !== true || !Number.isSafeInteger(number) || number < 1)) ||
    (customLabel !== undefined &&
      (kind !== 'card' || row.primary !== true || !valid(customLabel, 100))) ||
    (row.imported === true && (kind !== 'card' || row.primary !== true || !sourceInstanceId))
  )
    throw unavailable()

  return {
    instanceId,
    label,
    model,
    sourceInstanceId,
    kind,
    card,
    ...(row.primary === true ? { primary: true as const } : {}),
    ...(number !== undefined ? { number } : {}),
    ...(customLabel !== undefined ? { customLabel } : {}),
    ...(row.imported === true ? { imported: true as const } : {}),
  }
}

export function connectionLabel(profile: Profile) {
  if (profile.customLabel) return profile.customLabel
  if (!profile.primary || profile.kind !== 'card') return profile.label
  const provider =
    profile.card === 'other'
      ? t('Other compatible AI')
      : (CONNECT_AI_PROVIDERS.find(({ id }) => id === profile.card)?.name ?? profile.label)

  return t('{provider} - Connection {number}', { provider, number: profile.number ?? 1 })
}

export function profileProtocol(
  profile: Profile,
  binding: Awaited<ReturnType<typeof readBinding>>,
  legacy: EngineCards | undefined,
  owner: string,
) {
  if (
    binding.model !== profile.model ||
    (binding.kind === 'managed') !== (profile.kind === 'managed') ||
    (binding.kind === 'card' && binding.sourceInstanceId !== profile.sourceInstanceId)
  )
    throw unavailable()
  if (!profile.primary || profile.card !== 'other') return
  if (!binding.kind) return binding.protocol
  if (binding.kind === 'card' && profile.imported) return legacy?.resolve(owner, binding).protocol
}

function nextNumber(rows: Profile[], card: Profile['card']) {
  return (
    Math.max(
      0,
      ...rows.filter((row) => row.card === card && row.primary).map((row) => row.number ?? 1),
    ) + 1
  )
}

type ProfileAccount = { identity: Identity; scope: string; check: () => void }
type ProfileBinding = { legacy?: EngineCards; keys: KeyStore; root: string }

export function availableLegacy(
  legacy: EngineCards | undefined,
  account: ProfileAccount,
  profiles: Profile[],
) {
  const { owner, device } = account.identity
  const attached = new Set(profiles.filter((row) => row.primary).map((row) => row.sourceInstanceId))

  return (legacy?.available?.(owner, device) ?? []).filter((row) => !attached.has(row.instanceId))
}

export async function adoptLegacyProfile(
  { host, file, legacy, keys, root }: ProfileBinding & { host: EngineHost; file: string },
  account: ProfileAccount,
  rows: Profile[],
  id: string,
  ref: string,
  save: (rows: Profile[]) => Promise<LocalEngine>,
) {
  const candidate = availableLegacy(legacy, account, rows).find((row) => row.instanceId === id)

  if (!candidate || candidate.ref !== ref || candidate.card === 'mexerica') throw unavailable()
  const borrowed = rows.find(
    (row) => !row.primary && row.sourceInstanceId === id && row.model === candidate.model,
  )
  const previous = borrowed
    ? await readBinding(
        keys,
        engineProfile(root, account.scope, borrowed.instanceId).account,
      ).catch(() => null)
    : null
  const current = previous?.kind === 'card' && previous.ref === ref ? borrowed : undefined

  account.check()
  if (!current && rows.length >= 100) throw unavailable()
  verifiedProgram(file)
  const instanceId = current?.instanceId ?? host.create().instanceId

  try {
    const adopted = checked({
      instanceId,
      card: candidate.card,
      kind: 'card',
      label: candidate.card,
      model: candidate.model,
      primary: true,
      imported: true,
      number: nextNumber(rows, candidate.card),
      sourceInstanceId: id,
    })

    if (!current) await host.connectCard(instanceId, id, adopted.model, ref)
    account.check()
    await host.probe(instanceId)
    const state = await save([...rows.filter((row) => row !== current), adopted])
    const published = state.profiles.find((row) => row.instanceId === instanceId && row.ready)

    if (!published) throw unavailable()

    return published
  } catch (error) {
    account.check()
    if (!current) await host.remove(instanceId).catch(() => {})
    throw error
  }
}

export async function renameProfile(
  { legacy, keys, root }: ProfileBinding,
  account: ProfileAccount,
  rows: Profile[],
  id: string,
  label: string,
) {
  const item = rows.find((row) => row.instanceId === id && row.primary && row.kind === 'card')

  if (!item || typeof label !== 'string') throw unavailable()
  const next = checked({ ...item, customLabel: label.trim() })
  const key = engineProfile(root, account.scope, id).account
  const binding = await readBinding(keys, key)
  const secret = !binding.kind
    ? binding.key
    : binding.kind === 'card' && item.imported
      ? await legacy?.resolve(account.identity.owner, binding).key()
      : null

  if (!secret || containsProviderKey(next.customLabel ?? '', secret)) throw unavailable()
  account.check()

  return rows.map((row) => (row === item ? next : row))
}

export function planConnection(
  host: EngineHost,
  rows: Profile[],
  { card, label, instanceId: replace }: EngineSetup,
  model: string,
  source?: string,
) {
  const sameCard = rows.filter((row) => row.card === card)
  const previous = source
    ? sameCard.find((row) => row.sourceInstanceId === source && row.model === model)
    : sameCard.find((row) => row.primary && (card === 'mexerica' || row.instanceId === replace))
  const rotate = replace !== undefined

  if (previous?.primary && source) throw unavailable()
  if (rotate && (!previous || source || card === 'mexerica' || model !== previous.model))
    throw unavailable()
  if (!previous && rows.length >= 100) throw unavailable()
  if (rotate && previous) return { previous, profile: previous, rotate }
  const profile = checked({
    card,
    label,
    model,
    instanceId: previous?.instanceId ?? host.create().instanceId,
    kind: card === 'mexerica' ? 'managed' : 'card',
    sourceInstanceId: source ?? previous?.sourceInstanceId,
    primary: previous?.primary ?? (source ? undefined : true),
    number: !source && card !== 'mexerica' ? nextNumber(rows, card) : undefined,
  })

  return { previous, profile, rotate }
}

export function bindConnection(
  host: EngineHost,
  profile: Profile,
  value: EngineSetup['value'],
  source?: string,
) {
  const { card, instanceId, model } = profile

  if (card === 'mexerica') return host.connectManaged(instanceId, model)
  if (source) return host.connectCard(instanceId, source, model)
  if (
    !value?.apiKey ||
    isClaudeCodeSignIn(value.apiKey) ||
    !value.models.includes(model) ||
    (value.type !== 'openai-chat' && value.type !== 'anthropic-messages') ||
    (profile.customLabel && containsProviderKey(profile.customLabel, value.apiKey))
  )
    throw unavailable()

  return host.connect(
    instanceId,
    { model, protocol: value.type, baseUrl: value.baseUrl, models: [...new Set(value.models)] },
    value.apiKey,
  )
}

export async function connectProfile(
  host: EngineHost,
  rows: Profile[],
  setup: EngineSetup,
  model: string,
  source: string | undefined,
  check: () => void,
  publish: (rows: Profile[]) => Promise<LocalEngine>,
  save: (rows: Profile[]) => Promise<LocalEngine>,
) {
  const { previous, profile, rotate } = planConnection(host, rows, setup, model, source)
  const { instanceId } = profile

  try {
    await bindConnection(host, profile, setup.value, source)
    check()
    await host.probe(instanceId)
    const state = rotate
      ? await publish(rows)
      : await save([...rows.filter((row) => row !== previous), profile])
    const item = state.profiles.find((row) => row.instanceId === instanceId && row.ready)

    if (!item) throw unavailable()

    return item
  } catch (error) {
    if (!previous) await host.remove(instanceId).catch(() => {})
    throw error
  }
}

export function advertisedProfiles(state?: LocalEngine) {
  if (!state) return {}
  const withinBudget = modelReportBudget()

  return {
    mexericaEngine: {
      version: 1,
      build: state.build,
      profiles: state.profiles.map(
        ({ instanceId, label, kind, model, sourceInstanceId, ready, models }) => ({
          instanceId,
          label,
          kind,
          model,
          sourceInstanceId,
          ready,
          ...(models && { models: withinBudget(models) }),
        }),
      ),
    },
  }
}
