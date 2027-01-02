// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import {
  NO_CATALOG,
  capabilitiesPath,
  catalogPath,
  decodeCatalog,
  platformAnnounced,
} from '../../shared/mexerica/plugin-catalog.ts'
import { pluginRequest } from '../../src/mexerica/plugins/request.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'

import { t3Authorize } from './t3-oauth.ts'

import type { CatalogResult } from '../../shared/mexerica/plugin-catalog.ts'
import type { PluginOp, Snapshot } from '../../src/mexerica/plugins/contract.ts'

export async function runPlugin(teamId: string, op: PluginOp): Promise<Snapshot> {
  const { method, path, body } = pluginRequest(teamId, op)
  const account = await agentAccount()

  if (op.kind === 'connect' && op.target.provider === 't3') {
    body.token = await t3Authorize(op.target.endpoint ?? '')
  }
  if (op.kind === 'reauthorize') body.token = await t3Authorize(op.endpoint)
  stillCurrent(account)

  return callJson<Snapshot>(method, path, body, 30_000, account)
}

/**
 * Asks the server whether it has the catalog before reading it. Any failure (no route, no
 * announcement, 401/403, timeout, bad shape) answers "not available" so the app keeps its
 * current behavior; nothing is retried or faked.
 */
export async function readPluginCatalog(teamId: string): Promise<CatalogResult> {
  const account = await agentAccount()
  let result: CatalogResult = NO_CATALOG

  try {
    const announced = await callJson<unknown>(
      'GET',
      capabilitiesPath(teamId),
      undefined,
      10_000,
      account,
    )

    if (platformAnnounced(announced)) {
      const plugins = decodeCatalog(
        await callJson<unknown>('GET', catalogPath(teamId), undefined, 10_000, account),
      )

      if (plugins) result = { available: true, plugins }
    }
  } catch {
    result = NO_CATALOG
  }
  stillCurrent(account)

  return result
}

export const pluginChannels = {
  'mexerica:plugin-catalog': (_event: unknown, teamId: string) => readPluginCatalog(teamId),
  'mexerica:plugins': (_event: unknown, teamId: string, op: PluginOp) => runPlugin(teamId, op),
}
