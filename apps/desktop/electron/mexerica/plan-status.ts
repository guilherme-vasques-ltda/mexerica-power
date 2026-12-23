import {
  readStatusRules,
  revokeStatusRule,
} from '../../src/mexerica/plan-status-approval/client.ts'
import { callJson } from '../agent/http.ts'

import type { WhatsappRequest } from '../../src/mexerica/whatsapp/client.ts'

const request: WhatsappRequest = (method, path, body) => callJson(method, path, body)

/** The plan progress authorizations' IPC channels, spread into the app's (main-channels.ts). */
export const planStatusChannels = {
  'mexerica:planStatusRules': (_e: unknown, teamId: string, botId: string) =>
    readStatusRules(request, teamId, botId),
  'mexerica:revokePlanStatus': (_e: unknown, teamId: string, botId: string, id: string) =>
    revokeStatusRule(request, teamId, botId, id),
}
