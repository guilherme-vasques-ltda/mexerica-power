import { t } from '../../i18n'

import { sourcesText } from './copy'

import type { PersonalInbox } from '../../../shared/mexerica/personal-inbox'

export const inboxTitle = () => t('Personal Inbox')

export const inboxDescription = (inbox: PersonalInbox | null | undefined) =>
  t('See what waits for you in {name}, from your own account. Your Agents have no access to it.', {
    name: sourcesText(inbox),
  })
