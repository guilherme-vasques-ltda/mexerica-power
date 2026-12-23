// What Desktop's "Device apps" screen and card show (MEP-194), apart from React so it can be
// checked state by state. Three things stay apart on each row: what the system allows this app,
// what the person allowed this bot, and whether the bot can use it right now, which needs both.
import { locale, t } from '../../i18n/index.ts'

import { deviceAppsFor } from './contract.ts'
import { operationLabel } from './operations.ts'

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
    health: t('Health|deviceApp'),
  }[app]
}

export function accessLabel(access: DeviceAppAccess): string {
  return {
    none: t('No access|deviceApp'),
    read: t('Only view|deviceApp'),
    readWrite: t('View and create|deviceApp'),
  }[access]
}

/** What a Bot can do with an app at this access, in one line; the real operations, no more. */
export function capabilityText(app: DeviceAppId, access: DeviceAppAccess): string {
  if (access === 'none') return accessLabel('none')
  const write = access === 'readWrite'

  return {
    calendar: write
      ? t('Can see and add events. To change or delete one, it asks for your approval.')
      : t('Can see your events.'),
    reminders: write
      ? t(
          'Can see and add reminders. To complete, change or delete one, it asks for your approval.',
        )
      : t('Can see your reminders.'),
    notes: write
      ? t('Can search, read and add notes. It never changes or deletes notes.')
      : t('Can search and read your notes.'),
    contacts: t('Can look up your contacts.'),
    location: accessLabel(access),
    health: t('Steps, sleep and workouts by day. Read only.'),
  }[app]
}

/** What the person must do when macOS keeps an app from Mexerica; none when macOS allows it. */
export type MacBlock = { text: string; action: 'ask' | 'settings' | null }

export function macBlock(app: DeviceAppId, system: DeviceAppSystemStatus): MacBlock | null {
  const v = { app: appLabel(app) }

  switch (system) {
    case 'authorized':
      return null
    case 'not_determined':
      return {
        text: t(
          'macOS has not allowed Mexerica to use {app} yet. It asks once, only when you click.',
          v,
        ),
        action: 'ask',
      }
    case 'denied':
      return {
        text: t(
          'macOS blocked {app} for Mexerica. Turn Mexerica on in macOS settings to allow it.',
          v,
        ),
        action: 'settings',
      }
    case 'write_only':
      return {
        text: t(
          'macOS only lets Mexerica add items to {app}. To let the Bot read it, choose full access in macOS settings.',
          v,
        ),
        action: 'settings',
      }
    case 'restricted':
      return {
        text: t(
          'This Mac does not let Mexerica use {app}: an administrator or parental controls restrict it. It cannot be changed here.',
          v,
        ),
        action: null,
      }
    case 'unsupported':
      return { text: t('{app} is not available on this Mac.', v), action: null }
  }
}

const listFormat = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' })

export const appList = (apps: readonly DeviceAppId[]) => listFormat.format(apps.map(appLabel))

/** The line that says, first of all, what the picked Bot can do on this Mac right now. */
export function nowSummary(bot: string, rows: readonly AppRow[]): string {
  const apps = rows.filter((row) => row.available).map((row) => row.label)

  return apps.length > 0
    ? t('Right now {bot} can use: {apps}.', { bot, apps: listFormat.format(apps) })
    : t('Right now {bot} cannot use any app on this Mac.', { bot })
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
  access: DeviceAppAccess
  /** The choices this server offers for this app; writing only where it can. */
  choices: { value: DeviceAppAccess; label: string }[]
  /** The bot can use it now: the system allows it and the person allowed this bot. */
  available: boolean
  /** One line: what this Bot can do now, or that it has no access. */
  status: string
  /** Set while macOS keeps the app from Mexerica: why, and the one next step if there is one. */
  block: MacBlock | null
}

export function appRow(
  offer: DeviceAppOffer,
  thisMac: ThisMac,
  grants: DeviceAppGrant[],
  botId: string,
): AppRow {
  const system = thisMac.apps[offer.app] ?? 'unsupported'
  const granted =
    grants.find((g) => g.botId === botId && g.deviceId === thisMac.deviceId && g.app === offer.app)
      ?.access ?? 'none'
  const access = granted === 'readWrite' && !offer.write ? 'read' : granted
  const choices = (
    offer.write ? (['none', 'read', 'readWrite'] as const) : (['none', 'read'] as const)
  ).map((value) => ({ value, label: accessLabel(value) }))

  return {
    app: offer.app,
    label: appLabel(offer.app),
    access,
    choices,
    available: system === 'authorized' && access !== 'none',
    status: statusText(offer.app, system, access),
    block: macBlock(offer.app, system),
  }
}

function statusText(
  app: DeviceAppId,
  system: DeviceAppSystemStatus,
  access: DeviceAppAccess,
): string {
  if (access === 'none') return ''
  if (system !== 'authorized') return t('Allowed for this Bot, but macOS blocks it')

  return capabilityText(app, access)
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
  'health',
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

/** The item a removal deletes, in one line: its title and, for an event, when it starts. */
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
