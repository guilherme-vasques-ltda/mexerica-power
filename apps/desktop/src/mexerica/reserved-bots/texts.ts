import { t } from '../../i18n'

export const reservedText = {
  title: () => t('Reserved'),
  label: () => t('Reserved from other Bots'),
  hint: () =>
    t(
      'Other Bots cannot read this Bot’s chats, memory, files or instructions, and cannot message it. They only see its name and that it is reserved.',
    ),
  limit: () =>
    t('This is a line between Bots in Mexerica. It is not a lock on the computer the Bot runs on.'),
  sharing: () => t('To share something outside, the Bot asks you first and waits for a yes.'),
  releaseTitle: () => t('Release this Bot?'),
  releaseBody: () => t('Other Bots will be able to read and message it again. Nothing is deleted.'),
  release: () => t('Release|reserved'),
  readFailed: () => t('Could not load this setting'),
  changeFailed: () => t('Could not change this setting'),
  group: () => t('This Bot shares a chat with other Bots. Remove them from the chat first.'),
  folder: () =>
    t('Its working folder overlaps the folder of another Bot. Choose a folder of its own.'),
  unknownFailure: () => t('Something went wrong. Try again.'),
  badge: () => t('Reserved'),
  archivedTitle: () => t('Reserved Bots in the archive'),
  archivedHint: () => t('They stay protected while archived.'),
}

export const oincognitoText = {
  name: () => t('OIncognito'),
  summary: () => t('A reserved Bot that keeps what you talk about to itself.'),
  title: () => t('Create OIncognito'),
  intro: () =>
    t('OIncognito is a new Bot, reserved from the start. Nothing is created until you confirm.'),
  reserved: () => t('Reserved from other Bots. It keeps its memory to itself.'),
  access: () => t('It starts with the same access as any new Bot: Auto Mode, nothing extra.'),
  instructionsLabel: () => t('Its starting instructions'),
  exists: () => t('You already have OIncognito.'),
  create: () => t('Create OIncognito'),
  open: () => t('Open OIncognito'),
  creating: () => t('Creating…'),
  loading: () => t('Loading…'),
  cancel: () => t('Cancel'),
  failed: () => t('Could not create OIncognito. Try again.'),
}
