import {
  readStatusRules,
  revokeStatusRule,
} from '../../src/mexerica/plan-status-approval/client.ts'
import { callJson } from '../agent/http.ts'

/** The plan progress authorizations' IPC channels, spread into the app's (main-channels.ts). */
export const planStatusChannels = {
  'mexerica:planStatusRules': (_e: unknown, teamId: string, botId: string) =>
    readStatusRules(callJson, teamId, botId),
  'mexerica:revokePlanStatus': (_e: unknown, teamId: string, botId: string, id: string) =>
    revokeStatusRule(callJson, teamId, botId, id),
}
