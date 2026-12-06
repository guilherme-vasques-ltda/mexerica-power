import { t } from '../../i18n'

import type {
  NumberState,
  Power,
  SendMode,
  TranscriptionContacts,
  TurnRefusalReason,
  WakeMode,
} from './contract'
import type { MediaKind } from './messages'

/**
 * Every text of the WhatsApp screen, in one place. The transcription copy is final; the rest is
 * provisional and will be swapped here when the final copy arrives.
 */
export const waText = {
  title: () => t('WhatsApp'),
  number: () => t('Number'),
  riskTitle: () => t('Before linking WhatsApp'),
  riskBody: () =>
    t(
      'This connection uses WhatsApp Web through an unofficial client, not an official WhatsApp product. WhatsApp may limit or block the number. Use a number you can afford to lose.',
    ),
  riskBodyMore: () =>
    t(
      'By default the bot only reads, wakes when asked in the chat and asks before sending. Only contacts you mark can wake it.',
    ),
  riskAccept: () => t('I understand, continue'),
  riskOutdated: () => t('Update the app to read the current notice before linking WhatsApp.'),
  pairQr: () => t('Link with QR code'),
  pairCode: () => t('Link with a code'),
  qrHelp: () =>
    t('On your phone, open WhatsApp, go to Linked devices, tap Link a device and scan this code.'),
  qrWaiting: () => t('Waiting for the QR code…'),
  qrLabel: () => t('QR code to link WhatsApp'),
  phoneLabel: () => t('Phone number with country code, digits only'),
  getCode: () => t('Get code'),
  codeHelp: () =>
    t(
      'On your phone, open WhatsApp, go to Linked devices, tap Link with phone number and type this code.',
    ),
  phoneInvalid: () => t('Type 8 to 15 digits, starting with the country code.'),
  cancel: () => t('Cancel'),
  wake: () => t('When the bot wakes'),
  interval: () => t('Every how many minutes'),
  intervalRange: (min: number, max: number) => t('Between {min} and {max} minutes.', { min, max }),
  power: () => t('What the bot may do'),
  sendMode: () => t('Sending'),
  transcription: () => t('Transcription'),
  transcribeAudio: () => t('Transcribe audio'),
  transcribeAudioHint: () => t('Includes voice notes. The bot gets the text along with the audio.'),
  transcribeVideo: () => t('Transcribe videos'),
  transcribeVideoHint: () => t('Only the sound of the video becomes text.'),
  transcribeContacts: () => t('Whose messages to transcribe'),
  transcriptionNotReady: () => t('Set up your transcription key in the voice settings'),
  transcriptionPending: () => t('Applying to WhatsApp…'),
  transcriptionNotice: () =>
    t(
      'Audio leaves your server for the transcription provider only from these chats, and is deleted there within 7 days.',
    ),
  contacts: () => t('Contacts'),
  contactWakes: () => t('Wakes the bot'),
  contactsEmpty: () =>
    t('No contacts yet. A contact shows up here after sending a message to this number.'),
  contactUnnamed: () => t('Unnamed contact'),
  contactsFailed: () => t('Could not load contacts'),
  loadMore: () => t('Load more'),
  retry: () => t('Try again'),
  numberFailed: () => t('Could not load WhatsApp'),
  transcriptionFailed: () => t('Could not load transcription'),
  refusalTitle: () => t('The bot could not answer on WhatsApp'),
  disconnect: () => t('Disconnect'),
  disconnectTitle: () => t('Disconnect WhatsApp?'),
  disconnectBody: () => t('The bot stops reading and sending messages on this number.'),
  disconnected: () => t('WhatsApp disconnected'),
  removeOnPhone: () =>
    t('Also remove this device on your phone, in WhatsApp under Linked devices.'),
  changeFailed: () => t('Could not change WhatsApp'),
  linkFailed: () => t('Could not link WhatsApp'),
  conversations: () => t('Conversations'),
  unreadCount: (count: number) => t('{count} unread', { count }),
  search: () => t('Search by name, number or message'),
  filterAll: () => t('All'),
  filterUnread: () => t('Unread'),
  filterGroups: () => t('Groups'),
  group: () => t('Group'),
  conversationsEmpty: () =>
    t('No messages yet. A conversation shows up here after someone writes to this number.'),
  conversationsNoMatch: () => t('No conversation matches the search.'),
  conversationsFailed: () => t('Could not load conversations'),
  conversationFailed: () => t('Could not load this conversation'),
  pickConversation: () => t('Choose a conversation'),
  onlyYou: () => t('Only you see these messages. They give no orders to the bot.'),
  notConnected: () =>
    t('This number is not connected. New messages arrive again once it is linked.'),
  loadOlder: () => t('Load older messages'),
  byBot: () => t('Bot'),
  byPhone: () => t('You (phone)'),
  lastByBot: (text: string) => t('Bot: {text}', { text }),
  lastByPhone: (text: string) => t('You: {text}', { text }),
  unconfirmed: () => t('Not confirmed as sent'),
  transcript: (text: string) => t('Transcript: {text}', { text }),
  mediaNotSaved: () => t('Media not saved'),
  mediaSaving: () => t('Saving media…'),
  mediaRemoved: () => t('Media removed from this storage'),
  mediaSaved: () => t('Media saved'),
}

export const mediaText: Record<MediaKind | 'other', () => string> = {
  audio: () => t('Voice message'),
  video: () => t('Video'),
  image: () => t('Photo'),
  document: () => t('Document'),
  other: () => t('Media'),
}

export const stateText: Record<NumberState | 'unknown', () => string> = {
  off: () => t('Not linked|whatsapp'),
  pairing: () => t('Linking…|whatsapp'),
  connected: () => t('Linked'),
  reconnecting: () => t('Reconnecting…'),
  'needs-reconnect': () => t('Link again'),
  unknown: () => t('Unknown state'),
}

export const wakeText: Record<WakeMode, () => string> = {
  'on-demand': () => t('Only when asked in the chat'),
  'each-message': () => t('On each new message'),
  interval: () => t('At a fixed interval'),
}

export const powerText: Record<Power, () => string> = {
  view: () => t('Only read'),
  'reply-direct': () => t('Reply in direct chats'),
  'reply-groups': () => t('Reply in direct chats and groups'),
}

export const sendModeText: Record<SendMode, () => string> = {
  ask: () => t('Ask before sending'),
  auto: () => t('Send on its own'),
}

export const refusalText: Record<TurnRefusalReason, () => string> = {
  bot_gone: () => t('This bot no longer exists'),
  runtime_unpinned: () => t('Choose a Claude Code runtime for this bot'),
  runtime_unavailable: () =>
    t("This bot's runtime is not available. Check it in Settings → Computers."),
  runtime_device: () => t('For WhatsApp, choose a cloud runtime for this bot, not this computer'),
  runtime_not_claude: () => t('For WhatsApp, choose a Claude Code runtime for this bot'),
  runtime_transport: () =>
    t("This bot's runtime is not available. Check it in Settings → Computers."),
  runtime_signed_out: () => t("Sign in to your Claude account in this bot's runtime"),
  runtime_outdated: () => t("Update this bot's runtime"),
  unknown: () => t("Check this bot's runtime"),
}

export const contactsText: Record<TranscriptionContacts, () => string> = {
  marked: () => t('Only marked contacts'),
  all: () => t('All contacts'),
}
