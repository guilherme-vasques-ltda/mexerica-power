// `local_browser`'s fill_totp on Desktop (MEP-804): the agent asks for a one-time code to be
// entered on one of its conversation's tabs, and gets back only a status. It never names the
// login, the site, the field or the code. The person picks the login, reaches the challenge in a
// protected page the agent cannot drive, watch or record, and focuses the field; the code is
// computed then and written there once, without submitting.
//
// The protected page (a new WebContents outside the agent's tabs, in a session of its own, with
// capture, recording, streaming and debugging refused) is not part of this release:
// FILL_TOTP_RELEASED stays false and the capability is not announced until a platform proves
// that isolation. Until then every call answers manual_required, and the person types the code.
import { originAllowed } from './domains.ts'
import { fieldRefusal } from './field.ts'
import { codeAtSafeMoment, MAX_DRIFT_MS } from './timing.ts'

import type { Authorizations, FillBinding } from './authorization.ts'
import type { FieldFacts } from './field.ts'
import type { TotpStore } from './store.ts'
import type { Clocks } from './timing.ts'

export const FILL_TOTP_RELEASED = false as boolean

export type FillStatus = 'filled' | 'denied' | 'expired' | 'unavailable' | 'manual_required'

/** The person's protected page for one fill; nothing here reaches the agent. */
export type ProtectedPage = {
  /** The current document's id: a navigation gives a new one. */
  document: () => string
  /** The page's final URL now. */
  url: () => string
  /** Waits for the person to focus a field, until `deadlineMono`. */
  awaitField: (deadlineMono: number) => Promise<FieldFacts | 'timeout' | 'cancelled'>
  /** Whether the focused element is still the one `awaitField` described. */
  same: () => boolean
  /** Writes the code into that element through a private bridge, with input and change events. */
  write: (code: string) => Promise<boolean>
}

export type FillDeps = {
  /** The release gate: the protected flow is proven on this platform and the Vault is on. */
  ready: () => boolean
  account: () => Promise<{ userId: string; deviceId: string } | null>
  /** The origin of the conversation's own tab, null when the tab is not the conversation's. */
  tabOrigin: (session: string, tab: number) => string | null
  store: Pick<TotpStore, 'configured' | 'state' | 'forUse'>
  /** A login's title, shown to the person only. */
  describe: (id: string) => Promise<string | null>
  /** The person approves one fill on this computer and picks the login; null declines. */
  approve: (offer: {
    origin: string
    logins: { id: string; title: string }[]
  }) => Promise<string | null>
  flow: {
    open: (at: { origin: string; session: string; tab: number }) => Promise<ProtectedPage | null>
  } | null
  auth: Authorizations
  clocks: Clocks
  /** How long the person has from approval to focusing the field. */
  timeoutMs: number
}

type Call = { session: string; team: string; tab: number; turn?: string }

const CALL_KEYS = new Set(['t', 'action', 'session', 'team', 'tab', 'turn'])

const answer = (status: FillStatus) => ({
  content: [{ type: 'text' as const, text: JSON.stringify({ status }) }],
})

/** The call as the backend frames it, and nothing more: no script, path, field, origin or value. */
function callOf(raw: Record<string, unknown>): Call | null {
  if (Object.keys(raw).some((key) => !CALL_KEYS.has(key)) || raw.action !== 'fill_totp') return null
  const { session, team, tab, turn } = raw

  if (typeof session !== 'string' || !session || typeof team !== 'string') return null
  if (typeof tab !== 'number' || !Number.isSafeInteger(tab) || tab <= 0) return null
  if (turn !== undefined && typeof turn !== 'string') return null

  return { session, team, tab, ...(turn === undefined ? {} : { turn }) }
}

async function eligible(d: FillDeps, origin: string) {
  const logins: { id: string; title: string; revision: number }[] = []

  for (const id of await d.store.configured()) {
    const state = await d.store.state(id)

    if (state.state !== 'configured' || !state.origins.includes(origin)) continue
    logins.push({ id, title: (await d.describe(id)) ?? '', revision: state.revision })
  }

  return logins
}

type Approved = {
  page: ProtectedPage
  binding: FillBinding
  facts: FieldFacts
  deadline: number
  drifted: () => boolean
}

/** Up to the person focusing a field on the protected page, with the authorization spent. */
async function approve(
  d: FillDeps,
  flow: NonNullable<FillDeps['flow']>,
  call: Call,
  origin: string,
): Promise<Approved | FillStatus> {
  const wall0 = d.clocks.wall()
  const mono0 = d.clocks.mono()
  const drifted = () => Math.abs(d.clocks.wall() - wall0 - (d.clocks.mono() - mono0)) > MAX_DRIFT_MS
  const account = await d.account()

  if (!account) return 'unavailable'
  const logins = await eligible(d, origin)

  if (logins.length === 0) return 'manual_required'
  const picked = await d.approve({ origin, logins: logins.map(({ id, title }) => ({ id, title })) })
  const login = logins.find((one) => one.id === picked)

  if (!login) return 'denied'
  const page = await flow.open({ origin, session: call.session, tab: call.tab })

  if (!page) return 'manual_required'
  const binding: FillBinding = {
    userId: account.userId,
    requester: call.turn ?? call.session,
    session: call.session,
    team: call.team,
    deviceId: account.deviceId,
    item: login.id,
    revision: login.revision,
    tab: call.tab,
    document: page.document(),
    origin,
  }
  const token = d.auth.issue(binding)
  const deadline = mono0 + d.timeoutMs
  const facts = await page.awaitField(deadline)

  if (facts === 'timeout') return 'expired'
  if (facts === 'cancelled' || !originAllowed(page.url(), [origin])) return 'denied'
  const now = await d.account()
  const still = { ...binding, userId: now?.userId ?? '', document: page.document() }

  return d.auth.consume(token, still) ? { page, binding, facts, deadline, drifted } : 'expired'
}

/** From the spent authorization to the write: the key, the code and one write. */
async function write(d: FillDeps, a: Approved): Promise<FillStatus> {
  const { page, binding, facts, drifted } = a
  const { item, origin, revision } = binding

  if (drifted()) return 'unavailable'
  const use = await d.store.forUse(item)

  if (!use) return 'unavailable'
  let refused: FillStatus | null = null

  if (use.revision !== revision || !use.origins.includes(origin)) refused = 'unavailable'
  else if (fieldRefusal(facts, origin, use.secret.digits) !== null) refused = 'denied'
  if (refused) {
    use.secret.key.fill(0)

    return refused
  }
  const intact = () =>
    page.same() && page.document() === binding.document && originAllowed(page.url(), [origin])
  const timed = await codeAtSafeMoment(use.secret, d.clocks, {
    deadlineMono: a.deadline,
    verify: intact,
  })

  if (!timed.ok) return timed.status
  if (drifted()) return 'unavailable'
  if (!intact() || !d.auth.spend(item, timed.counter)) return 'denied'

  return (await page.write(timed.code)) ? 'filled' : 'denied'
}

export function createFillTotp(d: FillDeps) {
  return async (raw: Record<string, unknown>) => {
    const call = callOf(raw)

    if (!call) return answer('unavailable')
    const { flow } = d

    if (!d.ready() || !flow) return answer('manual_required')
    const origin = d.tabOrigin(call.session, call.tab)

    if (!origin) return answer('denied')
    const release = d.auth.claimTab(call.tab)

    if (!release) return answer('denied')
    try {
      const approved = await approve(d, flow, call, origin)

      return answer(typeof approved === 'string' ? approved : await write(d, approved))
    } catch {
      return answer('unavailable')
    } finally {
      release()
    }
  }
}
