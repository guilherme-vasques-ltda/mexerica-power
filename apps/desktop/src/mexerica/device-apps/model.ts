// What Desktop's "Device apps" screen and card show (MEP-194), apart from React so it can be
// checked state by state. Three things stay apart on each row: what the system allows this app,
// what the person allowed this bot, and whether the bot can use it right now, which needs both.
import { locale, t } from '../../i18n/index.ts'

import { deviceAppsFor } from './contract.ts'

import type {
  DeviceAppAccess,
  DeviceAppGrant,
  DeviceAppId,
  DeviceAppOffer,
  DeviceAppsCapabilities,
  DeviceAppSystemStatus,
  ThisMac,
} from './contract.ts'

export function appLabel(app: DeviceAppId): string {
  return {
    calendar: t('Calendar|deviceApp'),
    reminders: t('Reminders|deviceApp'),
    notes: t('Notes|deviceApp'),
    contacts: t('Contacts|deviceApp'),
    location: t('Location|deviceApp'),
  }[app]
}

export function accessLabel(access: DeviceAppAccess): string {
  return {
    none: t('No access|deviceApp'),
    read: t('Read only|deviceApp'),
    readWrite: t('Read and write|deviceApp'),
  }[access]
}

export function systemLabel(status: DeviceAppSystemStatus): string {
  return {
    authorized: t('Allowed by macOS'),
    write_only: t('macOS allows adding only'),
    denied: t('Blocked in macOS settings'),
    restricted: t('Restricted on this Mac'),
    not_determined: t('macOS has not been asked yet'),
    unsupported: t('Not available on this Mac'),
  }[status]
}

/** One operation a card names, in words; an unknown one gets a generic description. */
export function operationLabel(operation: string): string {
  const known: Record<string, string> = {
    create_event: t('Add an event'),
    update_event: t('Change an event'),
    delete_event: t('Delete an event'),
    create_reminder: t('Add a reminder'),
    update_reminder: t('Change or complete a reminder'),
    delete_reminder: t('Delete a reminder'),
    create_note: t('Add a note'),
    append_note: t('Change a note'),
    delete_note: t('Delete a note'),
    current_location: t('Read your approximate location once'),
  }

  return known[operation] ?? t('Change something in this app')
}

/** The apps "This Mac" lists: none on Windows or Linux, an older server or with the flag off. */
export function macApps(
  capabilities: DeviceAppsCapabilities,
  thisMac: ThisMac | null | undefined,
  isMac: boolean,
): DeviceAppOffer[] {
  if (!isMac || !thisMac) return []

  return deviceAppsFor(capabilities, 'macos').filter((offer) => offer.app !== 'location')
}

export type AppRow = {
  app: DeviceAppId
  label: string
  system: DeviceAppSystemStatus
  systemText: string
  access: DeviceAppAccess
  /** The choices this server offers for this app; writing only where it can. */
  choices: { value: DeviceAppAccess; label: string }[]
  /** The bot can use it now: the system allows it and the person allowed this bot. */
  available: boolean
  availableText: string
  /** The system has not been asked: a click may raise its prompt, once. */
  canAsk: boolean
  /** Blocked or restricted: only the system's settings can change it, so no prompt again. */
  needsSettings: boolean
  canRevoke: boolean
}

export function appRow(
  offer: DeviceAppOffer,
  thisMac: ThisMac,
  grants: DeviceAppGrant[],
  botId: string,
): AppRow {
  const system = thisMac.apps[offer.app] ?? 'unsupported'
  const access =
    grants.find((g) => g.botId === botId && g.deviceId === thisMac.deviceId && g.app === offer.app)
      ?.access ?? 'none'
  const choices = (
    offer.write ? (['none', 'read', 'readWrite'] as const) : (['none', 'read'] as const)
  ).map((value) => ({ value, label: accessLabel(value) }))
  const available = system === 'authorized' && access !== 'none'

  return {
    app: offer.app,
    label: appLabel(offer.app),
    system,
    systemText: systemLabel(system),
    access,
    choices,
    available,
    availableText: availableText(system, access),
    canAsk: system === 'not_determined',
    needsSettings: system === 'denied' || system === 'restricted' || system === 'write_only',
    canRevoke: access !== 'none',
  }
}

function availableText(system: DeviceAppSystemStatus, access: DeviceAppAccess): string {
  if (access === 'none') return t('Not allowed for this Bot')
  if (system !== 'authorized') return t('Allowed for this Bot, but macOS blocks it')

  return t('Available now')
}

/** The card a bot's change or location read waits on, as the server sent it. */
export type DeviceAppCardView = {
  cardId: string
  expiresAt: number
  app: DeviceAppId
  operation: string
  device: string
  /** For a removal: the title and start the device checks before it deletes. */
  item?: { title: string; start?: number }
}

const APPS: ReadonlySet<string> = new Set([
  'calendar',
  'reminders',
  'notes',
  'contacts',
  'location',
])

/** Reads only the card's own fields; a card's arguments are never shown. */
export function parseDeviceAppCard(input: unknown): DeviceAppCardView | null {
  const body = (input as { mexericaDeviceApp?: Record<string, unknown> } | null)?.mexericaDeviceApp

  if (!body || typeof body !== 'object') return null
  const { cardId, expiresAt, app, operation, device } = body
  const expires = typeof expiresAt === 'string' ? Date.parse(expiresAt) : Number.NaN

  if (
    typeof cardId !== 'string' ||
    cardId.length === 0 ||
    cardId.length > 100 ||
    !APPS.has(app as string) ||
    typeof operation !== 'string' ||
    typeof device !== 'string' ||
    Number.isNaN(expires)
  )
    return null

  const item = cardItem(body.item)

  return {
    cardId,
    expiresAt: expires,
    app: app as DeviceAppId,
    operation: operation.slice(0, 60),
    device: device.slice(0, 80),
    ...(item ? { item } : {}),
  }
}

function cardItem(value: unknown): DeviceAppCardView['item'] {
  const { title, start } = (value ?? {}) as { title?: unknown; start?: unknown }

  if (typeof title !== 'string') return undefined
  const at = typeof start === 'string' ? Date.parse(start) : Number.NaN

  return { title: title.slice(0, 120), ...(Number.isNaN(at) ? {} : { start: at }) }
}

const itemDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })

/**
 * The item a card's change touches, in one line: its title and its date, an event's start or the
 * last change of a note.
 */
export function cardItemText(item: DeviceAppCardView['item']): string {
  if (!item) return ''

  return [item.title, item.start === undefined ? '' : itemDate.format(item.start)]
    .filter(Boolean)
    .join(' · ')
}

export type CardState = 'open' | 'approved' | 'declined' | 'expired'

export function cardState(
  part: { state: string; output?: unknown },
  card: DeviceAppCardView,
  now: number,
): CardState {
  if (part.state === 'output-available')
    return (part.output as { approved?: unknown } | undefined)?.approved === true
      ? 'approved'
      : 'declined'
  if (part.state === 'output-error') return now >= card.expiresAt ? 'expired' : 'declined'

  return now >= card.expiresAt ? 'expired' : 'open'
}

export function cardStateText(state: CardState): string {
  return {
    open: t('Waiting for your answer'),
    approved: t('Approved once'),
    declined: t('Not approved. Nothing was changed.'),
    expired: t('This request expired. Nothing was changed.'),
  }[state]
}

/** The card's one sentence, for the screen and VoiceOver alike. */
export function cardSummary(card: DeviceAppCardView, bot: string): string {
  return t('{bot} asks to use {app} on {device}: {operation}.', {
    bot,
    app: appLabel(card.app),
    device: card.device,
    operation: operationLabel(card.operation),
  })
}

export type DeviceAppCardPart = {
  toolName: string
  state: string
  input?: unknown
  output?: unknown
}

/** A device app card the server published; the bot's own call under the same name is not one. */
export const isDeviceAppCardPart = (part: DeviceAppCardPart) =>
  part.toolName === 'device_app' && parseDeviceAppCard(part.input) !== null
