import { escapeHtml } from '@/lib/html'
import { isLoopbackHost } from '@/lib/oauth/redirect-uri'
import { BRAND_NAME } from '@/mexerica/brand'
import { browserFavicon } from '@/mexerica/browser-brand'
import { browserPage, providerButton } from '@/mexerica/browser-page'
import { languageFromAcceptLanguage, normalizeLanguage } from '@/mexerica/error-copy'

import {
  CONSENT_PATH,
  DURATIONS,
  MANAGE_PATH,
  SECOND_FACTOR_PATH,
  SIGN_IN_PATH,
  SIGN_OUT_PATH,
} from './contract'
import copyJson from './copy.json'

import type { TeamChoice } from './bots'
import type { ConnectionView } from './connections'
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { Context } from 'hono'

type CopyKey = keyof (typeof copyJson)['en']
const copies: Record<SupportedLanguage, Record<CopyKey, string>> = copyJson

/** The language of a page: the signed-in account's, else the browser's. */
export const pageLanguage = (c: Context, account?: string | null): SupportedLanguage =>
  normalizeLanguage(account) ?? languageFromAcceptLanguage(c.req.header('Accept-Language')) ?? 'en'

type Values = Record<string, string>

/** One text as HTML with no tags of its own. What fills it comes from outside, so it is escaped. */
function plain(
  lang: SupportedLanguage,
  key: CopyKey,
  values: Values = {},
  show = (escaped: string) => escaped,
) {
  return escapeHtml(copies[lang][key]).replace(/\{(\w+)\}/gu, (whole, name: string) => {
    const value = values[name]

    return value === undefined ? whole : show(escapeHtml(value))
  })
}

/** The same text for the body of a page, with what fills it in bold. */
const say = (lang: SupportedLanguage, key: CopyKey, values?: Values) =>
  plain(lang, key, values, (escaped) => `<b><bdi>${escaped}</bdi></b>`)

// Cloudflare's Email Obfuscation would swap the address for a script this page's CSP blocks.
const sayEmail = (lang: SupportedLanguage, key: 'codeSent' | 'signedInAs', email: string) =>
  `<!--email_off-->${say(lang, key, { email })}<!--/email_off-->`

/** Never framed, cached or scripted; a form may only end here or at the app's own address. */
export function pageHeaders(c: Context, redirectUri?: string) {
  const back = redirectUri ? ` ${new URL(redirectUri).origin}` : ''

  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Frame-Options', 'DENY')
  c.header(
    'Content-Security-Policy',
    `default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'${back}; base-uri 'none'; frame-ancestors 'none'`,
  )
}

function page(lang: SupportedLanguage, heading: CopyKey, body: string, values?: Values) {
  return browserPage({
    lang,
    title: `${plain(lang, heading, values)} · ${BRAND_NAME}`,
    heading: say(lang, heading, values),
    body,
    favicon: browserFavicon,
  })
}

const alert = (lang: SupportedLanguage, key?: CopyKey) =>
  key ? `<p role="alert">${say(lang, key)}</p>` : ''
const hidden = (name: string, value: string) =>
  `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`

export const messagePage = (lang: SupportedLanguage, key: 'invalid' | 'tooMany') =>
  page(lang, 'title', alert(lang, key))

/** Who asks, as the app calls itself, and where the access goes. */
export type Asker = { handle: string; name: string | null; redirectUri: string }

const appName = (lang: SupportedLanguage, name: string | null) => name ?? copies[lang].someApp

/** The host an access goes to, or null for an app on the person's own computer. */
export function destinationHost(redirectUri: string) {
  const url = new URL(redirectUri)

  return isLoopbackHost(url.hostname) ? null : url.host
}

function askerNotice(lang: SupportedLanguage, asker: Asker) {
  const host = destinationHost(asker.redirectUri)
  const to = host ? say(lang, 'returnsTo', { host }) : say(lang, 'returnsHere')

  return `<p class="dest">${to}</p><p class="warn">${say(lang, 'unverified')}</p>`
}

/** Where sign-in goes on to: the app's request, or the list of connected apps. */
export const afterSignIn = (handle: string) =>
  handle ? `${CONSENT_PATH}?request=${encodeURIComponent(handle)}` : MANAGE_PATH

export type SignInStep =
  | { step: 'email'; error?: CopyKey }
  | { step: 'code'; email: string; error?: CopyKey }
  | { step: 'mfa'; mfaToken: string; error?: CopyKey }

function signInFields(lang: SupportedLanguage, state: SignInStep) {
  const field = (name: string, key: CopyKey, attributes: string) =>
    `<label for="${name}">${say(lang, key)}</label><input id="${name}" name="${name}" ${attributes} required>`
  const code = 'type="text" autocomplete="one-time-code" autofocus'
  const digits = `${code} inputmode="numeric" pattern="[0-9]*"`

  if (state.step === 'mfa')
    return `<p>${say(lang, 'mfa')}</p>${alert(lang, state.error)}${hidden('mfa_token', state.mfaToken)}${field('mfa_code', 'mfaCode', code)}<button>${say(lang, 'continue')}</button>`
  if (state.step === 'code')
    return `<p>${sayEmail(lang, 'codeSent', state.email)}</p>${alert(lang, state.error)}${hidden('email', state.email)}${field('code', 'code', digits)}<button>${say(lang, 'continue')}</button>`

  return `${alert(lang, state.error)}${field('email', 'email', 'type="email" autocomplete="email"')}<button>${say(lang, 'sendCode')}</button>`
}

/** Why the sign-in is asked: the app that wants access, or the person's own list of apps. */
const signInWhy = (lang: SupportedLanguage, asker: Asker | null) =>
  asker
    ? `<p>${say(lang, 'signInWhy', { app: appName(lang, asker.name) })}</p>${askerNotice(lang, asker)}`
    : `<p>${say(lang, 'signInManage')}</p>`

/** The official sign-in, before any team or Bot is named. */
export function signInPage(
  lang: SupportedLanguage,
  opts: {
    asker: Asker | null
    state: SignInStep
    providers: { id: string; name: string }[]
    switching?: boolean
  },
) {
  const { asker, state } = opts
  const next = encodeURIComponent(afterSignIn(asker?.handle ?? ''))
  const providers = state.step === 'email' ? opts.providers : []
  const links = providers.map(({ id, name }) =>
    providerButton(
      id,
      `/auth/social/${id}/start?${opts.switching ? 'prompt=login&amp;' : ''}next=${next}`,
      say(lang, 'continueWith', { provider: name }),
    ),
  )

  const start = escapeHtml(afterSignIn(asker?.handle ?? ''))
  const offered = links.length ? `<div class="links">${links.join('')}</div>` : ''
  const again =
    state.step === 'email' ? '' : `<a class="switch" href="${start}">${say(lang, 'signIn')}</a>`

  return page(
    lang,
    'signIn',
    `${signInWhy(lang, asker)}${offered}<form method="post" action="${SIGN_IN_PATH}">${hidden('request', asker?.handle ?? '')}${signInFields(lang, state)}</form>${again}`,
  )
}

export type SecondFactor = {
  mfaToken: string
  next?: string
  /** The sign-in also connected Google or Apple to the account. */
  linked?: boolean
  error?: CopyKey
}

/** The second factor of a sign-in with Google or Apple that started in the browser. */
export const secondFactorPage = (
  lang: SupportedLanguage,
  opts: SecondFactor & { asker: Asker | null },
) =>
  page(
    lang,
    'signIn',
    `${opts.asker || opts.next === MANAGE_PATH ? signInWhy(lang, opts.asker) : ''}<form method="post" action="${SECOND_FACTOR_PATH}">${hidden('next', opts.next ?? '')}${opts.linked ? hidden('linked', '1') : ''}${signInFields(lang, { step: 'mfa', mfaToken: opts.mfaToken, error: opts.error })}</form><a class="switch" href="${escapeHtml(opts.next ?? '/auth/social/login')}">${say(lang, 'signIn')}</a>`,
  )

export type SignInFailure =
  'failedCancelled' | 'failedEmail' | 'failedProvider' | 'failedApp' | 'failedRetry'

/** Why Google or Apple did not sign the person in, with the way back to where they started. */
export const signInFailedPage = (
  lang: SupportedLanguage,
  why: SignInFailure,
  provider: string,
  next: string,
) =>
  page(
    lang,
    'signIn',
    `<p role="alert">${say(lang, why, { provider })}</p><a class="btn" href="${escapeHtml(next)}">${say(lang, 'startAgain')}</a>`,
  )

const choice = (type: 'checkbox' | 'radio', name: string, value: string, label: string) =>
  `<label class="choice"><input type="${type}" name="${name}" value="${escapeHtml(value)}"${type === 'radio' ? ' required' : ''}><span>${label}</span></label>`

/** The choice itself: one team, its Bots and for how long. Nothing comes marked. */
export function choicePage(
  lang: SupportedLanguage,
  opts: {
    asker: Asker
    user: { id: string; email: string }
    /** The account is being deleted, so it shares nothing. */
    closing?: boolean
    teams: TeamChoice[]
    teamId?: string
    error?: CopyKey
  },
) {
  const { asker, user, teams } = opts
  const here = escapeHtml(afterSignIn(asker.handle))
  const team = teams.length === 1 ? teams[0] : teams.find(({ id }) => id === opts.teamId)
  const deny = `<button class="secondary" name="decision" value="deny" formnovalidate>${say(lang, 'deny')}</button>`
  const bots = team?.bots.map((bot) =>
    choice('checkbox', 'bot', bot.id, `<bdi>${escapeHtml(bot.name)}</bdi>`),
  )
  const durations = (Object.keys(DURATIONS) as (keyof typeof DURATIONS)[]).map((key) =>
    choice('radio', 'duration', key, say(lang, key)),
  )
  const teamLinks = teams.map(
    ({ id, name }) =>
      `<a class="btn btn-secondary" href="${here}&amp;team=${encodeURIComponent(id)}"><bdi>${escapeHtml(name)}</bdi></a>`,
  )
  let body = `<p>${say(lang, opts.closing ? 'closing' : 'noBots')}</p>${deny}`

  if (team)
    body = `${hidden('team', team.id)}<p>${say(lang, 'team', { team: team.name })}</p><fieldset><legend>${say(lang, 'bots')}</legend>${bots!.join('')}</fieldset><fieldset><legend>${say(lang, 'duration')}</legend>${durations.join('')}</fieldset><p class="muted">${say(lang, 'after')}</p>${alert(lang, opts.error)}<div class="answers"><button class="secondary" name="decision" value="allow">${say(lang, 'allow')}</button>${deny}</div>`
  else if (teams.length)
    body = `<fieldset><legend>${say(lang, 'chooseTeam')}</legend>${teamLinks.join('')}</fieldset>${deny}`

  return page(
    lang,
    'heading',
    `${askerNotice(lang, asker)}<div class="scope">${say(lang, 'reads')}</div><form method="post" action="${CONSENT_PATH}">${hidden('request', asker.handle)}${hidden('account', user.id)}${body}</form><p class="switch">${sayEmail(lang, 'signedInAs', user.email)}<br><a href="${here}&amp;switch=1">${say(lang, 'switchAccount')}</a></p>`,
    { app: appName(lang, asker.name) },
  )
}

/** Every connected app of this account, each with the button that ends its access. */
export function connectionsPage(
  lang: SupportedLanguage,
  email: string,
  connections: ConnectionView[],
) {
  // The server does not know the person's time zone, so the page names the one it uses.
  const date = (iso: string) =>
    new Intl.DateTimeFormat(lang, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
      timeZoneName: 'short',
    }).format(new Date(iso))
  const cards = connections.map((connection) => {
    const host = connection.destination
    const read = connection.lastReadAt
      ? say(lang, 'lastRead', { date: date(connection.lastReadAt) })
      : say(lang, 'neverRead')

    return `<section class="scope"><p><b><bdi>${escapeHtml(appName(lang, connection.app))}</bdi></b></p><p>${host ? say(lang, 'returnsTo', { host }) : say(lang, 'returnsHere')}</p><p>${say(lang, 'team', { team: connection.team })}<br><bdi>${escapeHtml(connection.bots.join(', '))}</bdi></p><p>${say(lang, 'until', { date: date(connection.expiresAt) })}<br>${read}</p><form method="post" action="${MANAGE_PATH}">${hidden('connection', connection.id)}<button class="secondary">${say(lang, 'revoke')}</button></form></section>`
  })

  const list = cards.length ? cards.join('') : `<p>${say(lang, 'none')}</p>`

  return page(
    lang,
    'apps',
    `${list}<p class="muted">${say(lang, 'after')}</p><p class="switch">${sayEmail(lang, 'signedInAs', email)}<br><a href="${MANAGE_PATH}?switch=1">${say(lang, 'switchAccount')}</a></p><form method="post" action="${SIGN_OUT_PATH}"><button class="secondary">${say(lang, 'signOut')}</button></form>`,
  )
}
