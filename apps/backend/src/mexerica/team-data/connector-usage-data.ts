// The daily count of connector calls (MEP-1971), for the registry.
import { eraseAccountConnectorUsage } from '../connector-usage/store'

import { sweepErasedAccountRows } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

export const CONNECTOR_USAGE_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_connector_usage_daily',
    holds:
      'How many times an account used each connector per day: account, connector, origin and two counters; never the tool, content, team or server address',
    exported: false,
    why: 'Usage count of the source server',
    eraseAccount: eraseAccountConnectorUsage,
    /** A call that ends as its account is erased can write after the receipt. */
    sweep: sweepErasedAccountRows([['mexerica_connector_usage_daily', 'userId']]),
    expiresWithin: '90 days by default; the server setting allows 7 to 180 days',
  },
]
