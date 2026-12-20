// What the app reads to show the Linear page: the switch, which capabilities this server offers
// now, and the person's accounts from the three sources.
import { config } from '@/config'
import { isLinearConfigured } from '@/lib/byos/linear'

import { listAccounts } from './connections'
import { sealAvailable } from './seal'

import type { Owner } from './connections'
import type { LinearStatus } from './types'

/** GET /teams/:teamId/linear; with the switch off nothing is offered and no account is read. */
export async function linearStatus(owner: Owner): Promise<LinearStatus> {
  if (!config.mexericaLinear.enabled) {
    return {
      version: 1,
      enabled: false,
      capabilities: {
        accounts: false,
        keys: false,
        oauth: false,
        workspace: false,
        grants: false,
        tools: false,
        projectLinks: false,
        links: false,
      },
      accounts: [],
    }
  }
  const configured = isLinearConfigured()

  return {
    version: 1,
    enabled: true,
    capabilities: {
      accounts: true,
      keys: sealAvailable(),
      oauth: configured,
      workspace: configured,
      grants: true,
      tools: true,
      projectLinks: false,
      links: true,
      linkedTask: 1,
    },
    accounts: await listAccounts(owner),
  }
}
