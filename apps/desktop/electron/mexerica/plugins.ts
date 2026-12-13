// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { pluginRequest } from '../../src/mexerica/plugins/request.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'

import { t3Authorize } from './t3-oauth.ts'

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

export const pluginChannels = {
  'mexerica:plugins': (_event: unknown, teamId: string, op: PluginOp) => runPlugin(teamId, op),
}
