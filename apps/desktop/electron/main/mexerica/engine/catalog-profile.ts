import { CONNECT_AI_PROVIDERS } from '../../../../src/mexerica/connect-ai/catalog.ts'

import { unavailable } from './bindings.ts'

import type { LocalEngine, Profile } from '../../../../src/mexerica/engine/contract'

const cards = new Set<string>(['other', 'mexerica', ...CONNECT_AI_PROVIDERS.map(({ id }) => id)])
const valid = (value: unknown, max = 200): value is string =>
  typeof value === 'string' &&
  Boolean(value.trim()) &&
  value.length <= max &&
  !/[\r\n]/u.test(value)

export function checked(row: Profile): Profile {
  const { instanceId, label, model, sourceInstanceId, kind, card } = row

  if (
    !cards.has(card) ||
    !valid(label, 100) ||
    !valid(model) ||
    !/^engine-[a-f0-9-]{36}$/u.test(instanceId) ||
    (sourceInstanceId !== undefined &&
      !(kind === 'managed' && sourceInstanceId === 'default') &&
      !/^[a-f0-9-]{36}$/u.test(sourceInstanceId)) ||
    kind !== (card === 'mexerica' ? 'managed' : 'card')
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
  }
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
