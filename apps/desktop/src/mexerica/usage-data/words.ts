import { t } from '../../i18n'

import type { USAGE_EVENTS, USAGE_WITH_EVERY_EVENT } from '../../../shared/mexerica/usage-data'

type Events = typeof USAGE_EVENTS

/** A sentence for every event and field the sender lets out: a missing one does not compile. */
type Words = {
  [Name in keyof Events]: { says: string; fields: { [Key in keyof Events[Name]]: string } }
}

export const eventWords = (): Words => ({
  app_used_today: {
    says: t('The app was used today'),
    fields: { first_this_month: t('If it is the first day of use this month') },
  },
  app_quit: { says: t('The app was closed'), fields: { minutes: t('Minutes it stayed open') } },
  screen_opened: { says: t('A screen was opened'), fields: { screen: t('Which one') } },
  agent_chat_started: { says: t('A conversation was started'), fields: {} },
  agent_message_sent: {
    says: t('A message was sent to a Bot'),
    fields: { file_count: t('How many files went with it') },
  },
  task_ended: {
    says: t('A Bot ended a job'),
    fields: { finished: t('If it finished the job'), seconds: t('Seconds it took') },
  },
  chat_switch: {
    says: t('A conversation was shown'),
    fields: { ms: t('Milliseconds until it appeared') },
  },
  search_opened: { says: t('Search was opened'), fields: { source: t('Button or shortcut') } },
  update_downloaded: { says: t('An update was downloaded'), fields: {} },
  update_install_failed: { says: t('An update could not be installed'), fields: {} },
  renderer_error: {
    says: t('An error message appeared'),
    fields: { source: t('Part of the app') },
  },
  app_error: {
    says: t('Something in the app broke'),
    fields: { kind: t('Where it broke'), type: t('Type of error') },
  },
})

export const alongWords = (): Record<(typeof USAGE_WITH_EVERY_EVENT)[number], string> => ({
  version: t('App version'),
  platform: t('System: Mac, Windows or Linux'),
  arch: t('Type of processor'),
  timestamp: t('Date and time'),
  opening: t('A random number created each time the app opens and never saved'),
})
