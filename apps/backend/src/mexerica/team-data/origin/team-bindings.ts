// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { collection, sameId } from './steps'

import type { Domain, Target } from './types'
import type { TeamByosBindings } from '@/models'
import type { Document } from 'mongodb'

// Local keys and references only. Grant-based integrations still need their provider's
// acknowledgement. Keep those and unknown fields available to the revocation worker.
const local = [
  'awsRoles',
  'gcpServiceAccounts',
  'tencentAccounts',
  'aliyunAccounts',
  'volcengineAccounts',
  'azureAccounts',
  'huaweiAccounts',
  'grafanaInstances',
  'linodeAccounts',
  'hetznerAccounts',
  'onpremClusters',
  'betterStackIntegrations',
  'uptimeKumaInstances',
  'zeaburProviders',
  'vantaIntegrations',
  'secureframeIntegrations',
  'sonarqubeIntegrations',
  'upstashAccounts',
  'resendIntegrations',
] satisfies (keyof TeamByosBindings)[]

const name = 'team_byos_bindings'
const scope = (target: Target): Document => ({ _id: { $in: [target.oid, sameId(target.id)] } })
const keys = (target: Target) => ({
  ...scope(target),
  $or: local.map((field) => ({ [field]: { $exists: true } })),
})
const counts = async (target: Target) => ({
  [name]: await collection(name).countDocuments(keys(target)),
})

export const teamBindings: Domain = {
  name: 'team-bindings',
  kind: 'team',
  collections: [name],
  discover: async (target) => ({ counts: await counts(target) }),
  async erase(target, _manifest, session) {
    const bindings = collection(name)

    await bindings.updateMany(
      keys(target),
      { $unset: Object.fromEntries(local.map((field) => [field, ''])) },
      { session },
    )
    const remaining = await bindings.find(scope(target), { session }).toArray()

    for (const row of remaining) {
      const pending = Object.entries(row).some(
        ([key, value]) =>
          key !== '_id' && key !== 'updatedAt' && !(Array.isArray(value) && !value.length),
      )

      if (!pending) await bindings.deleteOne({ _id: row._id }, { session })
    }
  },
  residue: counts,
}
