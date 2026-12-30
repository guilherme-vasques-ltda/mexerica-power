// What research keeps for each person, for the registry.
import { sourceWatches } from '../drive/source-watch/store'
import { correctionAttempts } from '../research/correction-store'
import { researchSources } from '../research/sources/store'
import {
  eraseAccountResearch,
  researchTurnCollection,
  researchUsageCollection,
} from '../research/store'

import { sameTeam, sweepErasedAccountRows } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

/** A call that ends as its account is erased can write after the receipt. */
const sweep = sweepErasedAccountRows([
  ['mexerica_research_choices', '_id'],
  ['mexerica_research_turns', 'payerUserId'],
  ['mexerica_research_usage', 'payerUserId'],
  ['mexerica_research_corrections', 'userId'],
  ['mexerica_drive_source_watches', 'userId'],
  ['mexerica_research_sources', 'userId'],
])

export const RESEARCH_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_research_sources',
    holds: "A person's monitored public source settings and the last usable copy for their Agent",
    exported: false,
    why: 'A private preference and a cache refreshed at its public origin',
    eraseTeam: (teamId) => researchSources().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountResearch,
    sweep,
  },
  {
    collection: 'mexerica_research_keys',
    holds: "Each person's sealed web research keys",
    exported: false,
    why: 'A key is a secret, and it belongs to the person, not the team',
    reconnect: () =>
      Promise.resolve([
        {
          category: 'mexerica:research-keys',
          reason:
            'Web research keys are personal secrets and stay with each account on the source server',
          nextAction: 'On another server, each member adds their research keys again in Settings',
        },
      ]),
    eraseAccount: eraseAccountResearch,
  },
  {
    collection: 'mexerica_research_choices',
    holds: 'The research service each person has in use and which of their Bots may use each one',
    exported: false,
    why: "A choice of the Bots' maker, made with their own key",
    eraseAccount: eraseAccountResearch,
    sweep,
  },
  {
    collection: 'mexerica_research_turns',
    holds: "Each turn's research calls and the choice it started with, never what was searched",
    exported: false,
    why: 'Counters that hold the limit per turn',
    eraseTeam: (teamId) => researchTurnCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountResearch,
    sweep,
    expiresWithin: '7 days',
  },
  {
    collection: 'mexerica_research_usage',
    holds: "Each Bot's research calls per day, paid by its maker's key",
    exported: false,
    why: 'Counters that hold the daily limit',
    eraseTeam: (teamId) => researchUsageCollection().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountResearch,
    sweep,
    expiresWithin: '90 days',
  },
  {
    collection: 'mexerica_research_corrections',
    holds: 'Short-lived private correction checks, with statement fingerprints and public evidence',
    exported: false,
    why: 'Temporary account-owned review receipts that prevent repeated provider calls',
    eraseTeam: (teamId) => correctionAttempts().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountResearch,
    sweep,
    expiresWithin: '1 day',
  },
  {
    collection: 'mexerica_drive_source_watches',
    holds: 'Private Drive source watch selections and public evidence of changing values',
    exported: false,
    why: 'The person chooses which private documents to track against their own source',
    eraseTeam: (teamId) => sourceWatches().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => sourceWatches().deleteMany({ userId }),
    sweep,
  },
]
