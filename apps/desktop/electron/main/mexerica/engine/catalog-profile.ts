import { CONNECT_AI_PROVIDERS } from '../../../../src/mexerica/connect-ai/catalog.ts'
import { t } from '../../i18n.ts'

import { containsProviderKey } from '../compatible-provider-response.ts'

import { unavailable } from './bindings.ts'

import type { EngineHost } from './host.ts'
import type { EngineSetup, LocalEngine, Profile } from '../../../../src/mexerica/engine/contract'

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
      (kind !== 'card' || row.primary !== true || !valid(customLabel, 100)))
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
    number:
      !source && card !== 'mexerica'
        ? Math.max(0, ...sameCard.filter((row) => row.primary).map((row) => row.number ?? 1)) + 1
        : undefined,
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

export function advertisedProfiles(state?: LocalEngine) {
  if (!state) return {}

  return {
    mexericaEngine: {
      version: 1,
      build: state.build,
      profiles: state.profiles.map(
        ({ instanceId, label, kind, model, sourceInstanceId, ready }) => ({
          instanceId,
          label,
          kind,
          model,
          sourceInstanceId,
          ready,
        }),
      ),
    },
  }
}
