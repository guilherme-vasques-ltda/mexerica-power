// What device apps keep, for the registry (MEP-194). Every row belongs to one person: the bot's
// permissions on their own devices, the cards and calls waiting on them, and their iPhones.
import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

const PERSONAL = 'A permission or a device of one person, valid only on this server'

export const DEVICE_APPS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_mcp_device_grants',
    holds: 'Device-bound MCP consent, approved Bot, effective scopes and tool fingerprint',
    exported: false,
    why: 'Consent belongs to one person and device on this server',
    eraseTeam: (teamId) =>
      collection('mexerica_mcp_device_grants').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_mcp_device_grants').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_device_app_grants',
    holds: 'Which apps on a person’s own Mac or iPhone each of their bots may use',
    exported: false,
    why: PERSONAL,
    reconnect: async (teamId, session) =>
      (await collection('mexerica_device_app_grants').findOne(
        { teamId: sameTeam(teamId) },
        { session, projection: { _id: 1 } },
      ))
        ? [
            {
              category: 'mexerica:device-apps',
              reason:
                'What each bot may do with the apps on a person’s devices stays with that person on the source server',
              nextAction:
                'On another server, each member allows their bots again under Device apps',
            },
          ]
        : [],
    eraseTeam: (teamId) =>
      collection('mexerica_device_app_grants').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_device_app_grants').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_device_app_cards',
    holds: 'Cards a bot’s device app change or location read waits on: who, where and state',
    exported: false,
    why: 'A short-lived question to the person',
    eraseTeam: (teamId) =>
      collection('mexerica_device_app_cards').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_device_app_cards').deleteMany({ userId }),
    expiresWithin: '10 minutes after the card closes',
  },
  {
    collection: 'mexerica_device_app_human_turns',
    holds: 'Which message a person last typed in each conversation, to tell their turn apart',
    exported: false,
    why: 'Internal guard',
    eraseAccount: (userId) => collection('mexerica_device_app_human_turns').deleteMany({ userId }),
    expiresWithin: '1 day',
  },
  {
    collection: 'mexerica_device_app_installations',
    holds:
      'A person’s iPhones that answer device apps: an opaque id, the hash of its secret, a label and its operations',
    exported: false,
    why: PERSONAL,
    eraseAccount: (userId) =>
      collection('mexerica_device_app_installations').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_device_app_calls',
    holds:
      'Calls waiting for a person’s iPhone: references, the turn they came from and state; arguments and answers never stored',
    exported: false,
    why: 'Work in progress on a device',
    eraseAccount: (userId) => collection('mexerica_device_app_calls').deleteMany({ userId }),
    expiresWithin: '5 minutes',
  },
]
