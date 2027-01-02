import { t } from '../../../i18n/index.ts'
import { providerNames } from '../model.ts'

import type { CatalogPlugin } from '../../../../shared/mexerica/plugin-catalog.ts'
import type { Provider } from '../contract.ts'

export type CardStatus = 'active' | 'off' | 'unavailable'
export type CardLogo =
  { kind: 'provider'; provider: Provider } | { kind: 'whatsapp' | 'mail' | 'generic' }
export type PlatformTab = 'installed' | 'available'

export type Card = {
  key: string
  name: string
  description: string
  version: string
  origin: CatalogPlugin['origin']
  status: CardStatus
  logo: CardLogo
  /** Where setup and use live: the card only leads there. */
  flow: 'connectors' | 'mail' | null
}

const PREFIX = 'mexerica.'
const WHATSAPP = `${PREFIX}whatsapp`
const GMAIL = `${PREFIX}gmail`
const MAIL = `${PREFIX}mail`
const INTERNAL = /mexerica\.|nuphos|mcp__|engine|runtime|harness/iu

const providerOf = (id: string): Provider | undefined => {
  const name = id.startsWith(PREFIX) ? id.slice(PREFIX.length) : ''

  return Object.hasOwn(providerNames, name) ? (name as Provider) : undefined
}

/** Delegation and WhatsApp already have their own tile and setup on the Plugins page; the platform adds no second one. */
const hasOwnTile = (id: string) => id === WHATSAPP || providerOf(id) !== undefined

/** A name or line the server wrote is shown only when it names no internal part. */
const safe = (value: string) => (INTERNAL.test(value) ? '' : value.trim())

function describe(plugin: CatalogPlugin, provider: Provider | undefined) {
  if (provider) return t('Bots hand code tasks to this service.')
  if (plugin.id === WHATSAPP) return t('Your Bot reads and answers its own WhatsApp number.')
  if (plugin.id === GMAIL) return t('Bots read and send mail from the Gmail accounts you allow.')
  if (plugin.id === MAIL)
    return t('Read and answer your email inside Mexerica. Nothing is sent until you click Send.')

  return safe(plugin.description)
}

function logoOf(id: string, provider: Provider | undefined): CardLogo {
  if (provider) return { kind: 'provider', provider }
  if (id === WHATSAPP) return { kind: 'whatsapp' }
  if (id === GMAIL || id === MAIL) return { kind: 'mail' }

  return { kind: 'generic' }
}

function nameOf(plugin: CatalogPlugin, provider: Provider | undefined) {
  if (provider) return providerNames[provider]
  if (plugin.id === MAIL) return t('Email')

  return safe(plugin.name) || t('Mexerica Plugins')
}

const flowOf = (id: string): Card['flow'] =>
  id === GMAIL ? 'connectors' : id === MAIL ? 'mail' : null

const STATUS: Record<CatalogPlugin['state'], CardStatus> = {
  available: 'active',
  unavailable: 'off',
  error: 'unavailable',
}

/** One card per identity (the server's id is the identity); the ones with an old tile are left out. */
export function platformCards(plugins: readonly CatalogPlugin[]) {
  const seen = new Set<string>()
  const cards: Card[] = []

  for (const plugin of plugins) {
    if (seen.has(plugin.id) || hasOwnTile(plugin.id)) continue
    seen.add(plugin.id)
    const provider = providerOf(plugin.id)

    cards.push({
      key: plugin.id,
      name: nameOf(plugin, provider),
      description: describe(plugin, provider),
      version: plugin.version,
      origin: plugin.origin,
      status: STATUS[plugin.state],
      logo: logoOf(plugin.id, provider),
      flow: flowOf(plugin.id),
    })
  }

  return cards
}

/** Active ones are installed; the whole catalog lists the others first, then those. */
export const cardsOnTab = (cards: readonly Card[], tab: string): Card[] => {
  const installed = cards.filter((card) => card.status === 'active')

  if (tab === 'installed') return installed

  return tab === 'available'
    ? [...cards.filter((card) => card.status !== 'active'), ...installed]
    : []
}

export const statusText = (status: CardStatus) =>
  status === 'active' ? t('Active') : status === 'off' ? t('Turned off') : t('Unavailable')

export const statusReason = (status: CardStatus) =>
  status === 'active'
    ? t('Ready to use.')
    : status === 'off'
      ? t('Not turned on for your team, your account or this Bot, or not connected yet.')
      : t('Could not check this plugin right now. Try again in a moment.')

export const originText = (origin: CatalogPlugin['origin']) =>
  origin === 'builtin' ? t('Comes with the app') : t('Third-party')

/** The server's refusal codes (a suspended plugin, a denied action) as plain translated sentences. */
export function refusalText(code: string | undefined): string {
  switch (code) {
    case 'plugin_suspended':
      return t('This plugin is paused. Your settings are kept.')
    case 'team_not_approved':
      return t('Your team has not turned this plugin on.')
    case 'holder_not_granted':
      return t('The account owner has not allowed this plugin.')
    case 'bot_not_granted':
      return t('This Bot is not allowed to use this plugin.')
    case 'channel_not_granted':
      return t('This connection is not allowed to use this plugin.')
    case 'server_denied':
      return t('This plugin is turned off on this server.')
    case 'legacy_denied':
    case 'overlay_denied':
      return t('This plugin is turned off in the settings of its service.')
    case 'not_declared':
    case 'unavailable':
    case 'plugin_permission_denied':
      return t('This plugin cannot do that.')
    case undefined:
    default:
      return t('This action was not allowed.')
  }
}
