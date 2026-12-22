// Original clean-room implementation for Mexerica (MEP-898).
import { db } from '@/lib/db'

import { eraseAccountTexts } from '../search/forget-texts'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

export const SEARCH_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_message_search_index',
    holds:
      'Full-text search index of visible message bodies and attachment names/texts per team and session',
    exported: false,
    why: 'Derived search index rebuilt from messages',
    eraseTeam: (teamId) =>
      collection('mexerica_message_search_index').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_message_search_index').deleteMany({ ownerUserId: userId }),
  },
  {
    collection: 'mexerica_attachment_texts',
    holds: 'Redacted extracted text from uploaded attachments used for full-text search',
    exported: false,
    why: 'Derived search text extracted from attachments',
    eraseTeam: (teamId) =>
      collection('mexerica_attachment_texts').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountTexts,
  },
  {
    collection: 'mexerica_search_backfill_state',
    holds: 'Watermark and replica lease for background message search backfill',
    exported: false,
    why: 'Internal server indexing cursor, not user or team content',
    keptBecause:
      'It holds only an internal ObjectId watermark, lease timestamps, and completion date',
  },
]
