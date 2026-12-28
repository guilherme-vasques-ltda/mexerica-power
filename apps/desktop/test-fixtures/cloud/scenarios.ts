import { eligibleCloudRead, sameCloudOffer } from '../../src/mexerica/computers/cloud-preview-state'

import type { AgentDeviceList } from '../../src/api/device-types'
import type {
  CloudOffer,
  CloudPreview,
  CloudRead,
  CloudStatus,
} from '../../src/mexerica/computers/cloud-preview-state'

const statuses: readonly CloudStatus[] = [
  'awaitingPayment',
  'confirmingPayment',
  'preparing',
  'active',
  'blocked',
  'renewalDue',
  'suspended',
  'ending',
  'ended',
]

export function cloudFixture(params: URLSearchParams) {
  const scenario = params.get('scenario')
  const usd = params.get('currency') === 'USD'
  let offer: CloudOffer = {
    revision: 'fixture-v1',
    currency: usd ? 'USD' : 'BRL',
    amountMinor: usd ? 123 : 456,
    region: usd ? 'US' : 'BR',
    vcpus: 2,
    memoryGiB: 4,
  }
  const status = statuses.find((value) => value === scenario)
  const updated = (status: CloudStatus): CloudRead => ({
    kind: 'subscription',
    status,
    periodEnd: '2030-01-15',
    ...(status === 'active' ? { needsAI: true } : {}),
  })
  const read = status
    ? updated(status)
    : eligibleCloudRead({
        enabled: scenario !== 'hidden' && scenario !== 'legacy',
        authorized: scenario !== 'permission',
        compatibleAI: scenario !== 'ai',
        enabledRegion: scenario !== 'region',
        hasStock: scenario !== 'stock',
        verifiedOffer: scenario === 'unverified' ? null : offer,
      })
  const preview: CloudPreview = {
    read,
    confirm: async (reviewed) => {
      if (read.kind !== 'offer' || !sameCloudOffer(reviewed, offer))
        return { kind: 'updated', read: { kind: 'unavailable', reason: 'offer' } }
      if (scenario === 'lostStock')
        return { kind: 'updated', read: { kind: 'unavailable', reason: 'stock' } }
      if (scenario === 'changed' && offer.revision === 'fixture-v1') {
        offer = { ...offer, revision: 'fixture-v2', amountMinor: offer.amountMinor + 100 }

        return { kind: 'changed', offer }
      }

      return { kind: 'updated', read: { kind: 'subscription', status: 'awaitingPayment' } }
    },
  }
  const list: AgentDeviceList = {
    devices:
      status === 'active' || status === 'suspended' || scenario === 'legacy'
        ? [
            {
              deviceId: 'fixture-box',
              label: 'Demo Box',
              platform: 'linux',
              access: 'owner',
              online: true,
              box: {
                provider: scenario === 'legacy' ? 'instabox' : 'stock',
                state: 'running',
                suspended: status === 'suspended' ? true : undefined,
              },
            },
          ]
        : [],
  }

  return { preview, list }
}
