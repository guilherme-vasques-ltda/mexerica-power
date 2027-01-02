import { t } from '../../i18n'

import type {
  NumberState,
  Power,
  SendMode,
  TranscriptionContacts,
  TurnRefusalReason,
  WakeMode,
} from './contract'
import type { Period } from './media'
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
  botReadsHistory: () => t('Let the bot read older messages'),
  botReadsHistoryHint: () =>
    t('Messages brought from the phone when it was linked. Off: only you see them here.'),
  retention: () => t('Keep received messages for'),
  retentionDays: (n: number) => t('{n} days', { n }),
  retentionUnset: () => t('Not chosen yet'),
  retentionHint: () => t("After this time, messages are also deleted from the bot's computer."),
  retentionUnsetHint: () =>
    t(
      "Until you choose, messages stay on the bot's computer, but they leave the app after 90 days.",
    ),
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
  contentLeft: () =>
    t(
      "Some WhatsApp data is still on the bot's computer. To try deleting it again, connect WhatsApp and disconnect it once more.",
    ),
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
  hostPaused: () =>
    t(
      "WhatsApp is paused — the bot's computer is off. Messages keep arriving in WhatsApp on your phone; Mexerica reads and answers them again when that computer is back on.",
    ),
  hostBridgeNote: () =>
    t(
      "WhatsApp runs on the bot's computer, not on the Mexerica server. Turn that computer on to link, read and answer.",
    ),
  hostMissingTitle: () => t('WhatsApp needs a computer with Mexerica Desktop'),
  hostMissingBody: () =>
    t(
      "This Bot runs on a server runtime or on a computer that is off. WhatsApp connects only on the Bot's own computer, never on the server: move the Bot to a computer with Mexerica Desktop open, then link the number.",
    ),
  hostMissingWhere: () => t("Change it in Runtime, in the Bot's details."),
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
  mediaTab: () => t('Media|tab'),
  mediaFile: () => t('Media file'),
  download: () => t('Download'),
  downloadMedia: (name: string) => t('Download {name}', { name }),
  showMedia: () => t('Show photo'),
  playMedia: () => t('Play'),
  mediaLoading: () => t('Loading…'),
  mediaReadFailed: () => t('Could not open this media'),
  mediaDeviceOff: () => t('Turn on Mexerica on your computer to open it here.'),
  mediaKept: () =>
    t(
      'Media stay in your storage until you delete them here. Deleting here does not delete them from the phone.',
    ),
  mediaListFailed: () => t('Could not load the media'),
  noMedia: () => t('No saved media yet.'),
  noMediaMatch: () => t('No media matches these filters.'),
  photos: () => t('Photos'),
  audios: () => t('Audio|media'),
  videos: () => t('Videos'),
  documents: () => t('Documents'),
  byConversation: () => t('Conversation'),
  allConversations: () => t('All conversations'),
  otherConversation: () => t('Other conversation'),
  byPeriod: () => t('Date'),
  selectMedia: (name: string) => t('Select {name}', { name }),
  selectAll: () => t('Select all'),
  clearSelection: () => t('Clear selection'),
  selectedMedia: (count: number, size: string) => t('{count} selected · {size}', { count, size }),
  remove: () => t('Remove'),
  removeMediaTitle: (count: number, size: string) =>
    t('Remove {count} media ({size})?', { count, size }),
  removeMediaBody: () =>
    t(
      "They are removed only from the bot's storage (this computer or your drive), not from WhatsApp on the phone or from the sender's chat. The messages stay in the conversation, marked “Media removed from this storage”. This cannot be undone.",
    ),
  mediaRemovedCount: (count: number, size: string) =>
    t('{count} media removed · {size} freed', { count, size }),
  mediaNotRemoved: (count: number) =>
    t('{count} media could not be removed now. Try again.', { count }),
  mediaRemoveFailed: () => t('Could not remove the media'),
}

export const periodText: Record<Period, () => string> = {
  any: () => t('Any date'),
  week: () => t('Last 7 days'),
  month: () => t('Last 30 days'),
  'older-month': () => t('Older than 30 days'),
  'older-quarter': () => t('Older than 90 days'),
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
  runtime_device: () =>
    t('This server cannot answer WhatsApp on a computer yet. Ask the server admin to update it.'),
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
