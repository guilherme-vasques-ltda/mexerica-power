import { locale } from '../../i18n/index.ts'

import { ES } from './text-es.ts'
import { PT_BR } from './text-pt.ts'

import type { SignInMethod } from './contract.ts'

/**
 * The management panel is an internal tool: its words exist in English, Portuguese and Spanish only, kept
 * here instead of the app's nine locale files. Any other language reads the English.
 */
const EN = {
  nav: 'Management',
  title: 'Management',
  description:
    'Figures for this server, visible only to its admins. Counts and sums only: no conversation content.',
  timezone: 'Windows are counted in UTC; times are shown in America/Sao_Paulo.',
  tabOverview: 'Overview',
  tabUsage: 'Usage',
  tabPeople: 'People',
  tabAudit: 'Audit',
  tabTickets: 'Reports',
  ticketsTitle: 'Reports from people',
  ticketsHint:
    'Problems people sent to the team from a chat, after approving the card. Secrets and personal data were hidden before they saw it.',
  ticketsAll: 'All',
  ticketNew: 'New',
  ticketInReview: 'In review',
  ticketResolved: 'Resolved',
  noTickets: 'No reports here yet.',
  ticketBug: 'Defect',
  ticketFeature: 'Request',
  ticketFromDev: 'Sent with @dev',
  ticketFromBot: 'Offered by the Bot',
  ticketSteps: 'Steps',
  ticketApp: 'App',
  ticketPerson: 'Person',
  ticketIssue: 'Issue',
  ticketNoIssue: 'Not created',
  ticketMoveFailed: 'Could not change this report',
  ticketScreenshots: 'Screenshots',
  ticketShowScreenshots: 'Show screenshots',
  ticketScreenshotsFailed: 'Could not load the screenshots',
  ticketFixedIn: 'Fixed in',
  ticketFixedInPlaceholder: 'Version, as 1.2.3 (optional)',
  ticketResolve: 'Mark resolved',
  ticketCancel: 'Cancel',
  loadFailed: 'Could not load these figures',
  retry: 'Retry',
  notOnServer: 'This server does not offer these figures yet.',
  activePeople: 'Active people',
  activeHint: 'People whose message ran a bot turn',
  day: 'Today (24h)',
  week: '7 days',
  month: '30 days',
  stickiness: 'DAU / MAU',
  signups: 'Sign-ups',
  total: 'Total',
  newToday: 'New today',
  new7d: 'New in 7 days',
  new30d: 'New in 30 days',
  activation: 'First bot use (30 days)',
  teams: 'Teams',
  activeTeams24h: 'Active in 24h',
  activeTeams7d: 'Active in 7 days',
  activeTeams30d: 'Active in 30 days',
  bots: 'Bots',
  botsTotal: 'Bots',
  botsPublic: 'Shared with the team',
  botsActive7d: 'Active in 7 days',
  botsActive30d: 'Active in 30 days',
  botsCreated30d: 'Created in 30 days',
  month_: 'Month',
  mexericaAi: 'Mexerica AI',
  requests: 'Requests',
  failed: 'Failed',
  tokensIn: 'Tokens in',
  tokensOut: 'Tokens out',
  estimatedCost: 'Estimated cost',
  people: 'People',
  byPlan: 'By plan',
  plan: 'Plan',
  planNone: 'none',
  transcription: 'Transcription and translation',
  minutes: 'Minutes',
  chars: 'Translated characters',
  models: 'Bot models (Claude Code, Codex and others)',
  range: 'Period',
  range7d: 'Last 7 days',
  range30d: 'Last 30 days',
  rangeLastMonth: 'Last month',
  tokens: 'Tokens',
  provider: 'Provider',
  team: 'Team',
  unpriced: 'Some models have no price on this server, so the cost is a floor.',
  costNote: 'Estimated from list prices; nothing here is billed.',
  topPeople: 'Who used the most this month',
  topHint: 'By internal id. The e-mail shows only when you open a record.',
  noTeam: 'No team',
  noUse: 'No use recorded this month.',
  openRecord: 'Open record',
  closeRecord: 'Close',
  record: 'Record',
  name: 'Name',
  email: 'E-mail',
  since: 'Account since',
  aiThisMonth: 'Mexerica AI this month',
  auditTitle: 'Who opened what',
  auditHint: 'Every admin route opened, kept for 13 months. Searches are not kept.',
  when: 'When',
  admin: 'Admin',
  route: 'Route',
  status: 'Status',
  loadMore: 'Load more',
  noAudit: 'Nothing recorded yet.',
  tabMetering: 'Metering',
  tabCost: 'Cost',
  meteringHint:
    "Each use of a metered service, counted once. Use on the person's own key shows demand and costs this server nothing. Kept for 13 months.",
  costHint:
    'Estimated from the cost table set on this server; nothing here is billed. Uses on own keys cost nothing.',
  uses: 'Uses',
  service: 'Service',
  key: 'Key',
  keyOurs: "Server's key",
  keyOwn: 'Own key',
  units: 'Units',
  ownKeyUses: 'Uses on own keys',
  unpricedUses: 'Some uses on the server key have no price yet; the cost is a floor.',
  noMetering: 'Nothing metered this month.',
  costByService: 'Cost by service',
  costByDay: 'Cost by day',
  day_: 'Day (UTC)',
  topPayers: 'Highest cost by person',
  topTeams: 'Highest cost by team',
  topBots: 'Highest cost by Bot',
  person: 'Person',
  bot: 'Bot',
  unitSeconds: 'Minutes',
  unitChars: 'Characters',
  serviceMexericaAi: 'Mexerica AI',
  serviceVoiceLive: 'Live voice',
  serviceTranscription: 'Transcription',
  serviceTranslation: 'Translation',
  serviceWebSearch: 'Web search',
  serviceJev: 'Jev',
  serviceImage: 'Image generation',
  tabAccounts: 'Sign-ups',
  accountsTitle: 'Who signed up',
  accountsHint:
    'Every account on this server. Only account details: no conversation content. Countries are the two-letter code Cloudflare reports; the IP address is never kept.',
  searchAccounts: 'Search by e-mail or name',
  sortBy: 'Sort by',
  sortCreated: 'Sign-up date',
  sortLastUse: 'Last use',
  sortEmail: 'E-mail',
  sortName: 'Name',
  orderDesc: 'Newest first',
  orderAsc: 'Oldest first',
  colJoined: 'Signed up',
  colSignIn: 'Signs in with',
  colLastUse: 'Last use',
  colSignupCountry: 'Country at sign-up',
  colLastCountry: 'Country at last sign-in',
  methodEmail: 'E-mail',
  methodGoogle: 'Google',
  methodApple: 'Apple',
  methodOidc: 'Company sign-in',
  noAccounts: 'No account matches.',
  accountsShown: 'accounts',
  xBotTitle: '@mexericabot on X',
  xBotHint:
    'The account that answers on X when someone saves a post with the extension. Connecting opens your browser: sign in to X as the bot there.',
  xBotConnected: 'Connected as',
  xBotNotConnected: 'Not connected',
  xBotNeedsReconnect: 'Needs to be connected again',
  xBotNotConfigured: 'The X keys are not set on this server.',
  xBotConnect: 'Connect @mexericabot',
  xBotReconnect: 'Connect again',
  xBotOpened: 'Finish in the browser, then come back here.',
  xBotFailed: 'Could not start the connection. Try again.',
}

export type AdminTextKey = keyof typeof EN

const TEXTS: Record<'en' | 'pt-BR' | 'es', Record<AdminTextKey, string>> = {
  en: EN,
  'pt-BR': PT_BR,
  es: ES,
}

export function adminText(key: AdminTextKey, language: string = locale): string {
  return TEXTS[language === 'pt-BR' || language === 'es' ? language : 'en'][key]
}

export const ADMIN_TEXT_KEYS = Object.keys(EN) as AdminTextKey[]
export const ADMIN_TEXT_PT_BR = PT_BR
export const ADMIN_TEXT_ES = ES

/** Numbers and money in the app's language. */
export function adminNumber(value: number, language: string = locale): string {
  return new Intl.NumberFormat(language).format(value)
}

export function adminUsd(value: number, language: string = locale): string {
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value > 0 && value < 1 ? 4 : 2,
  }).format(value)
}

export function adminTime(iso: string, language: string = locale): string {
  const at = new Date(iso)

  return Number.isNaN(at.getTime())
    ? ''
    : at.toLocaleString(language, {
        timeZone: 'America/Sao_Paulo',
        dateStyle: 'short',
        timeStyle: 'short',
      })
}

/** An internal id, cut to its last six characters for lists. */
export const shortId = (id: string) => (id.length > 6 ? `…${id.slice(-6)}` : id)

/** The plan a request ran under; "none" until plans exist on this server. */
export const planLabel = (plan: string) => (plan === 'none' ? adminText('planNone') : plan)

const METHOD_KEY = {
  email: 'methodEmail',
  google: 'methodGoogle',
  apple: 'methodApple',
  oidc: 'methodOidc',
} as const satisfies Record<SignInMethod, AdminTextKey>

export const signInLabel = (method: SignInMethod, language: string = locale) =>
  adminText(METHOD_KEY[method], language)

/** A two-letter country as its name in the app's language, with the code beside it; "—" when unknown. */
export function accountCountry(code: string | null, language: string = locale): string {
  if (!code) return '—'
  let name: string | undefined

  try {
    name = new Intl.DisplayNames([language], { type: 'region' }).of(code)
  } catch {
    name = undefined
  }

  return name && name !== code ? `${name} (${code})` : code
}
