import { CONNECT_AI_PROVIDERS } from '../../../../src/mexerica/connect-ai/catalog.ts'
import { t } from '../../i18n.ts'

import { unavailable } from './bindings.ts'

import type { LocalEngine, Profile } from '../../../../src/mexerica/engine/contract'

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
