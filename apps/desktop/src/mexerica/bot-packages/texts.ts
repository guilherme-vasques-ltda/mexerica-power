import { locale, t } from '../../i18n'

import type { Locale } from '../../i18n'
import { localizePackageCard as localizeCard } from './packageLocales'

import type { BotPackageCard } from './contract'
import type { CatalogMessages } from './packageLocales'

type Loader = () => Promise<{ default: CatalogMessages }>

// One chunk per language, loaded only when the catalog is offered.
const loaders: Record<Locale, Loader> = {
  en: () => import('./loaders/en'),
  'zh-TW': () => import('./loaders/zh-TW'),
  'zh-CN': () => import('./loaders/zh-CN'),
  ja: () => import('./loaders/ja'),
  ko: () => import('./loaders/ko'),
  th: () => import('./loaders/th'),
  id: () => import('./loaders/id'),
  es: () => import('./loaders/es'),
  'es-AR': () => import('./loaders/es-AR'),
  'pt-BR': () => import('./loaders/pt-BR'),
  'pt-PT': () => import('./loaders/pt-PT'),
  fr: () => import('./loaders/fr'),
  hi: () => import('./loaders/hi'),
  it: () => import('./loaders/it'),
  bn: () => import('./loaders/bn'),
  ru: () => import('./loaders/ru'),
  ur: () => import('./loaders/ur'),
  gn: () => import('./loaders/gn'),
  de: () => import('./loaders/de'),
  pl: () => import('./loaders/pl'),
  uk: () => import('./loaders/uk'),
}

let loaded: Promise<CatalogMessages> | undefined

/** The catalog's text in the app's language; a missing translation keeps the text the server sent. */
export const catalogMessages = () => {
  if (!loaded) {
    loaded = loaders[locale]()
      .then((module) => module.default)
      .catch(() => ({}))
  }

  return loaded
}

export const localizePackageCard = (card: BotPackageCard, messages: CatalogMessages = {}) =>
  localizeCard(card, messages, t)

export const packageText = {
  complete: () => t('Complete Bots'),
  completeHint: () => t('They come with instructions, skills, commands and starting notes.'),
  title: () => t('Add a complete Bot'),
  by: (author: string, version: string) =>
    `${t('By {author}', { author })} · ${t('Version {version}', { version })}`,
  does: () => t('What it does'),
  examples: () => t('Try asking'),
  skills: () => t('Skills'),
  commands: () => t('Commands'),
  notes: () => t('Starting notes'),
  notesHint: () =>
    t('Notes for you. The Bot does not read them. What it must follow goes in its instructions.'),
  routines: () => t('Routines'),
  routinesOff: () => t('They arrive turned off. You choose which ones to turn on.'),
  instructions: () => t('Instructions'),
  connections: () => t('Connections it uses'),
  ownConnections: () =>
    t(
      'The Bot comes without any account or key. You connect your own and choose what this Bot may use.',
    ),
  required: () => t('Required'),
  recommended: () => t('Recommended'),
  requiredMissing: () =>
    t('You can add the Bot now. What needs a missing connection waits until you connect it.'),
  connect: (name: string) => t('Connect {name}', { name }),
  connected: () => t('Connected'),
  notConnected: () => t('Not connected'),
  ready: () => t('Ready'),
  notAllowed: () => t('Connected. Now allow it in this Bot’s connections.'),
  unread: () => t('Could not check this connection'),
  have: () => t('You already have this Bot'),
  upToDate: () => t('Up to date'),
  update: () => t('Update'),
  updateNamed: (name: string) => t('Update {name}', { name }),
  updating: () => t('Updating…'),
  updateHint: () => t('Updating keeps your changes, conversations and memory.'),
  updated: () => t('Bot updated'),
  instructionsKept: () => t('You had changed the instructions, so yours were kept.'),
  updateFailed: () => t('Could not update the Bot. Try again.'),
  download: () => t('Download'),
  downloaded: () => t('Bot package saved'),
  downloadFailed: () => t('Could not save the Bot package'),
  add: () => t('Add Bot'),
  addAnother: () => t('Add another'),
  adding: () => t('Adding…'),
  addFailed: () => t('Could not add the Bot. Try again.'),
  notReady: () => t('The Bot is not ready yet. Try again.'),
  cancel: () => t('Cancel'),
  section: () => t('Bot package'),
  note: (number: number) => t('Note {number}', { number: String(number) }),
  removeNote: (number: number) => t('Remove note {number}', { number: String(number) }),
  addNote: () => t('Add note'),
  save: () => t('Save'),
  saving: () => t('Saving…'),
  notesFailed: () => t('Could not save the notes'),
  notesChanged: () => t('The notes changed somewhere else. Check them and save again.'),
  readFailed: () => t('Could not load the Bot package'),
}
