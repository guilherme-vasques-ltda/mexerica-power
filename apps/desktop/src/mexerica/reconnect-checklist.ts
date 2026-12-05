// The lines Mexerica adds to a team ZIP's reconnect checklist come from the server in English
// (MEP-183). They are told apart by category and shown in the app's language; any other line
// keeps the server's text.
import { t } from '../i18n/index.ts'

import type { TeamImportPreview } from '../types/team-migration.ts'

type Line = TeamImportPreview['excluded'][number]

const LINES: Record<string, () => Pick<Line, 'reason' | 'nextAction'>> = {
  'mexerica:plugins-connection': () => ({
    reason: t('Composio sign-ins are personal credentials and are not migrated'),
    nextAction: t(
      'Each member connects their services again through Composio, names them and chooses again which Bots may use them',
    ),
  }),
  'mexerica:connection-permissions': () => ({
    reason: t(
      'What each Bot may do with each connection belongs to connections that are not migrated',
    ),
    nextAction: t('After reconnecting, choose again in each Bot which connections it may use'),
  }),
  'mexerica:voice-keys': () => ({
    reason: t('Voice keys are personal secrets and stay with each account on the source server'),
    nextAction: t('On another server, each member adds their voice keys again in Settings'),
  }),
}

export function reconnectLine(line: Line): Pick<Line, 'reason' | 'nextAction'> {
  return Object.hasOwn(LINES, line.category) ? LINES[line.category]() : line
}
