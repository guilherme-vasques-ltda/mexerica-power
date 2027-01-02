// Mexerica (MEP-2769): the computers an open conversation can move between, one row each.
import { selectorBoxes } from '../../components/agent/panel/selectorBoxes.ts'
import { t } from '../../i18n/index.ts'
import { quotaSignedOut } from '../../lib/runtimeQuota.ts'
import { agentDisplayName } from '../../views/settings/agentPresentation.ts'
import { agentProvider } from '../../types/runtime.ts'
import { friendlyComputerName } from '../computers/computer-name.ts'

import type { AgentDevice } from '../../api/device-types'
import type { SelectorBox } from '../../components/agent/panel/selectorBoxes'
import type { ThisComputer } from '../../lib/agentName'
import type { RuntimeInstance, RuntimeQuota } from '../../types/runtime'

export type Place = {
  id: string
  kind: 'this' | 'other' | 'cloud'
  name: string
  /** The agent a move there runs on: absent when the place cannot take this conversation. */
  runtimeId?: string
  access?: AgentDevice['access']
  disabledReason?: string
}

export type CurrentPlace = Pick<Place, 'kind' | 'name'>

type Input = {
  options: RuntimeInstance[]
  devices: AgentDevice[]
  value: { id?: string; provider: RuntimeInstance['provider']; label: string } | null
  thisComputer: ThisComputer
  quotas?: ReadonlyMap<string, RuntimeQuota>
}

function kindOf(box: SelectorBox, thisComputer: ThisComputer): Place['kind'] {
  const local = box.agents[0]?.local

  if (box.id === 'cloud' || box.device?.box || local?.box) return 'cloud'

  return thisComputer &&
    local?.deviceId === thisComputer.deviceId &&
    local.ownerUserId === thisComputer.userId
    ? 'this'
    : 'other'
}

const nameOf = (box: SelectorBox) =>
  box.id === 'cloud' ? t('Cloud') : friendlyComputerName(box.label)

const connected = (agent: RuntimeInstance) =>
  agent.local?.online !== false || Boolean(agent.local.agentUnavailable)

const signedIn = (agent: RuntimeInstance) =>
  agent.local?.signedIn !== false && !agent.local?.signInEnded

/** The agent of the conversation's AI that can take it there, preferring one of the same name. */
function agentThere(box: SelectorBox, input: Input, current: RuntimeInstance | undefined) {
  const provider = input.value?.provider
  const ai = provider ? agentProvider(provider).label : ''
  const same = box.agents.filter(
    (agent) =>
      agent.provider === provider &&
      !agent.local?.agentUnavailable &&
      !agent.deletion &&
      !agent.starting,
  )

  if (!box.agents.some(connected)) return { disabledReason: t('Turned off') }
  if (same.length === 0) return { disabledReason: t('No {ai}', { ai }) }
  const online = same.filter(connected)

  if (online.length === 0) return { disabledReason: t('Turned off') }
  const usable = online.filter(signedIn)

  if (usable.length === 0) return { disabledReason: t('{ai} needs sign-in', { ai }) }
  if (box.device?.memoryBlocked) return { disabledReason: t('No free memory') }
  const rank = (agent: RuntimeInstance) =>
    Number(!current || agentDisplayName(agent) !== agentDisplayName(current)) * 2 +
    Number(quotaSignedOut(input.quotas?.get(agent.id)))

  return { runtimeId: usable.toSorted((a, b) => rank(a) - rank(b))[0]?.id }
}

/** Where the conversation is, and every other computer it could be on. */
export function places(input: Input): { current: CurrentPlace | null; places: Place[] } {
  const { value, devices, thisComputer } = input
  const boxes = selectorBoxes(input.options, devices)
  const here = boxes.find((box) => box.agents.some((agent) => agent.id === value?.id))
  const current = here?.agents.find((agent) => agent.id === value?.id)
  const others = boxes
    .filter((box) => box !== here)
    .map((box): Place => ({
      id: box.id,
      kind: kindOf(box, thisComputer),
      name: nameOf(box),
      ...(box.device?.access ? { access: box.device.access } : {}),
      ...agentThere(box, input, current),
    }))
  const listed = new Set(boxes.map((box) => box.device?.deviceId))
  const empty = devices
    .filter((device) => !listed.has(device.deviceId))
    .map((device): Place => {
      const box: SelectorBox = {
        id: `device:${device.deviceId}`,
        label: device.label,
        device,
        agents: [],
        unavailable: null,
      }
      const ai = value ? agentProvider(value.provider).label : ''

      return {
        id: box.id,
        kind: device.box ? 'cloud' : device.deviceId === thisComputer?.deviceId ? 'this' : 'other',
        name: nameOf(box),
        disabledReason: device.online === false ? t('Turned off') : t('No {ai}', { ai }),
      }
    })

  return {
    current: here
      ? { kind: kindOf(here, thisComputer), name: nameOf(here) }
      : value && { kind: 'other', name: value.label },
    places: [...others, ...empty].sort(
      (a, b) => Number(Boolean(a.disabledReason)) - Number(Boolean(b.disabledReason)),
    ),
  }
}
