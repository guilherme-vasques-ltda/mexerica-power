// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bridgeRequest } from '../../shared/mexerica/bot-bridge.ts'
import { agentAccount, callJson } from '../agent/http.ts'

export const botBridgeChannels = {
  'mexerica:botBridge': async (_event: unknown, teamId: string, op: unknown) => {
    const { path, body } = bridgeRequest(teamId, op)
    const account = await agentAccount()

    return callJson('POST', path, body, 30_000, account)
  },
}
