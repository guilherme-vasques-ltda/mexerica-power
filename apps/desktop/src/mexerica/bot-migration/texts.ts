// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import type { MigrationNote } from '../../../shared/mexerica/bot-migration'

export const migrationText = {
  local: () => t('Choose what to send. You’ll confirm creation on the next screen.'),
  openBot: () =>
    t('In OpenBot server settings, export a transfer with settings and any files your Bots need.'),
  grokBot: () =>
    t('Use a ZIP from Migrator by OpenBot or add this skill to a temporary helper in Grok Bot.'),
  request: () =>
    t(
      'List my Bots and groups. Ask what to export and get my permission for files. Make a ZIP and tell me what was left out.',
    ),
  invalid: () => t('Could not read this ZIP. Export it again.'),
  unsupported: () => t('Choose an OpenBot or Grok Bot export.'),
  limit: () => t('This export is too large. Export fewer items.'),
  disabled: () => t('Bot imports are turned off.'),
  empty: () => t('No Bots to import. Choose another ZIP.'),
  hints: () =>
    t('Account names stay on this computer. On the next screen you can select matching models.'),
  missingMember: () => t('Select every member to include this group and its routines.'),
  missingFile: () => t('Include the files used in instructions and routines.'),
  review: () => t('Check instructions and memories before sending. Routines start paused.'),
  manual: () => t('Keep these instructions and set up each routine manually.'),
  reconnect: () => t('Reconnect accounts in Connectors and review access for each Bot.'),
  test: () =>
    t(
      'Ask for a draft with sample data and no sending. Check the result and times, then pause the original routines before enabling these.',
    ),
  excluded: () => t('Left out'),
}

export function noteKind(kind: MigrationNote['kind']) {
  return {
    history: t('History'),
    memory: t('Memories'),
    skill: t('Skills'),
    file: t('Files'),
    routine: t('Routines'),
    group: t('Groups'),
    instructions: t('Instructions'),
    settings: t('Settings'),
    avatar: t('Photo'),
    bot: t('Bots'),
  }[kind]
}

const reasons: Record<string, () => string> = {
  missing: () => t('Missing'),
  invalid: () => t('Invalid data'),
  archived: () => t('Archived'),
  duplicate: () => t('Already listed'),
  limit: () => t('Over the limit'),
  shared: () => t('Shared item'),
  'group-memory': () => t('Group memory'),
  'missing-member': () => t('Missing member'),
  history: () => t('Chat history'),
  unsupported: () => t('Unsupported format'),
  conflict: () => t('Conflicting versions'),
  once: () => t('One-time run'),
  flow: () => t('Workflow'),
  interval: () => t('Interval'),
  event: () => t('Event'),
  timezone: () => t('Time zone'),
  manual: () => t('Manual setup'),
}

export function reasonText(code: string) {
  return Object.hasOwn(reasons, code) ? reasons[code]() : code
}
