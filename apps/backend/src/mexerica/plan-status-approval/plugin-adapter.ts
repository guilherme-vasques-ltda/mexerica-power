import { services } from '../plugins/runtime'
import { allowed } from '../plugins/service'

import { planStatusApproval } from './adapter'
import { mongoLedger } from './mongo-ledger'

type Hooks<Proof> = Pick<
  Parameters<typeof planStatusApproval<Proof>>[0],
  'enabled' | 'current' | 'manages'
>

export function pluginPlanStatusApproval<Proof>(hooks: Hooks<Proof>) {
  return planStatusApproval({
    ...hooks,
    ledger: mongoLedger(),
    plan: (scope, id) => services.store.find(scope, id),
    connections: (scope) => allowed(services, scope, scope.botId),
    read: (scope, id) => services.store.find(scope, id),
  })
}
