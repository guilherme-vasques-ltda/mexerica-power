// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const DOCTEXT_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_doc_texts',
  holds: 'Cached plain text segments extracted from PDF and Office attachments',
  exported: false,
  why: 'Derived cache from short-lived transfer objects that are not migrated',
  eraseTeam: (teamId) =>
    db()
      .collection('mexerica_doc_texts')
      .deleteMany({ teamId: sameTeam(teamId) }),
  expiresWithin: '30 days',
}
