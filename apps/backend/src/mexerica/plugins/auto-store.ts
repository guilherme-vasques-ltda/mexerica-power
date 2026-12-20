// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The connection rule that sends without the card, and what it already sent (MEP-1421).
import { missing } from './contract'
import { pluginConnections, pluginPlans } from './store'

import type { AutoRule } from './auto-policy'
import type { Scope } from './contract'

const owner = ({ teamId, userId }: Scope) => ({ teamId, userId })

export const autoStore = {
  /** Only while the Bot may still send after confirmation; `null` turns the rule off. */
  async setRule(scope: Scope, id: string, botId: string, rule: AutoRule | null) {
    const field = `connection.auto.${botId}`
    const result = await pluginConnections().updateOne(
      rule
        ? { ...owner(scope), _id: id, [`connection.grants.${botId}`]: 'approve' }
        : { ...owner(scope), _id: id },
      rule ? { $set: { [field]: rule } } : { $unset: { [field]: '' } },
    )

    if (!result.matchedCount) throw missing()
  },
  /** Plans the rule sent to this connection for this Bot since `since`. */
  async sentSince(scope: Scope, botId: string, connectionId: string, since: number) {
    return pluginPlans().countDocuments({
      ...owner(scope),
      botId,
      autoTo: connectionId,
      createdAt: { $gte: new Date(since) },
    })
  },
}
export type AutoStore = typeof autoStore
