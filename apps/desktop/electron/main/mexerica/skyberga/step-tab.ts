// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 338] -- Which tab and which form a step belongs to are read in one place. */
// Which tab of a browser the steps are in, and what was typed there. The helper numbers the page's
// element and its address apart, and only the numbers leave it: `started/helper:element:address`.
import { putsOff } from './notice-labels.ts'
import { isBody, isBrowser, isField, recipientOf } from './recipient.ts'
import { sameSurface } from './surface-policy.ts'
import { sameWindow } from './window-view.ts'

import type { PointWindow } from './point-reply.ts'
import type { Drafts } from './recipient.ts'
import type { StepBinding } from './step-draft.ts'
import type { WorkReport } from './step-left.ts'
import type { Shown } from './step-place.ts'
import type { Sight, StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/**
 * Another tab, and with `exact` also another address in the same one, told by the one helper that
 * saw both. Numbers from two helpers, or from a browser opened again, cannot be compared: they say
 * nothing, as a missing one. A page changes its own address as it is filled, so `exact` is only
 * for what was shown, while nothing was done on it.
 */
export function otherTab(shown: string | undefined, now: string | undefined, exact = false) {
  if (!shown || !now) return false
  const read = (tab: string) => {
    const parts = tab.split(':')
    const address = parts.pop()
    const element = parts.pop()

    return { helper: parts.join(':'), element, address }
  }
  const before = read(shown)
  const after = read(now)

  return (
    before.helper === after.helper &&
    (before.element !== after.element || (exact && before.address !== after.address))
  )
}

/**
 * Whether a page that took the place of another is still in its tab. The helper gives each page
 * loaded a new number, so the tab is told by its address, or by its name being the only one that
 * changed: going to another tab changes none.
 */
export function sameTabLoaded(before: Loaded, after: Loaded) {
  if (!before.tab || !after.tab) return false
  const helperOf = (tab: string) => tab.split(':').slice(0, -2).join(':')
  const addressOf = (tab: string) => tab.slice(tab.lastIndexOf(':'))

  if (helperOf(before.tab) !== helperOf(after.tab)) return false
  if (sameTab(before.tab, after.tab) || addressOf(before.tab) === addressOf(after.tab)) return true
  if (!before.tabNames || before.tabNames.length !== after.tabNames?.length) return false
  // Safari shows no tabs while there is only one.
  if (!before.tabNames.length) return before.window.bundleId === 'com.apple.Safari'
  const left = [...after.tabNames]

  for (const name of before.tabNames) {
    const at = left.indexOf(name)

    if (at >= 0) left.splice(at, 1)
  }

  return left.length === 1
}

/** The tab a look at the front window saw: `started/helper:element:address`. */
export const tabOf = (seen: { startTime?: string; stepTab?: string } | null | undefined) =>
  seen?.stepTab && seen.startTime ? `${seen.startTime}/${seen.stepTab}` : undefined

/** What goes along with a key or a click, to ask again about the tab right before it. */
export type TabWatch = { moved?: (tab: string | undefined) => boolean }
/** Where a key, a scroll or a menu goes. `behind`: that window may be covered by another one. */
export type InputTarget = PointWindow & TabWatch & { behind?: true }

type Loaded = Pick<Sight, 'tab' | 'tabNames'> & { window: Pick<StepWindow, 'bundleId'> }
type Tabbed = { tab?: string; exact?: boolean }
/** A place, with what goes along with its step. */
export type InTab<P> = P & { binding?: StepBinding }

/**
 * Runs a step held to the tab of its place or, when none is known there, to the first one it sees.
 * That one comes back with the result, for the steps that only fill after it. `another`: a reading
 * showed a tab other than the one of the place, which a later reading that cannot be compared does
 * not undo. The first one seen is no such proof: its page may still have been arriving.
 */
export async function inTab<P extends Tabbed & { content: string | null }, R>(
  place: P | null,
  act: (place: InTab<P> | null) => Promise<R>,
): Promise<R & { tab?: string; another?: true }> {
  let tab = place?.tab
  const seen: { another?: true } = {}
  const moved = (now: string | undefined) => {
    if (otherTab(tab, now, place?.exact)) {
      if (place?.tab) seen.another = true

      return true
    }
    tab ??= now

    return false
  }
  const binding = { ...(place?.content && { place: place.content }), moved }
  const result = await act(place && { ...place, binding })

  return { ...result, ...seen, ...(tab && { tab }) }
}

/** A step that only fills is held to its tab as it acts. Once refused, it looks before trying again. */
export async function stillInTab(place: Tabbed | null, look: () => Promise<Tabbed | null>) {
  return place?.tab && otherTab(place.tab, (await look())?.tab) ? 'changed' : 'here'
}

/**
 * What the app itself typed in one tab, with nothing since but scrolling, looking and choosing in
 * it. `window` is that tab's, as read after it, and `generation` ends with a pause. `paused`: a
 * field of this tab was typed before one, and is read back no more.
 */
export type Wrote = {
  tab: string
  generation: number
  fields: WorkStep[]
  window?: StepWindow
  paused?: boolean
  /** The options pressed since. */
  picks?: WorkStep[]
}

/**
 * The tabs that go from one call to the next. `typed` was typed in and not acted on since. `seen`
 * is the one last shown, unless a step since may have loaded another page (`moved`). `hold` is the
 * one to keep when another is in front. `picks`: the options pressed before any text was typed.
 */
export type Tabs = {
  typed?: string
  seen?: string
  hold?: string
  moved?: boolean
  wrote?: Wrote
  picks?: WorkStep[]
}

/** The same tab element, whatever its address says now. Without both numbers nobody knows. */
export const sameTab = (a?: string, b?: string) =>
  !!a && !!b && a.slice(0, a.lastIndexOf(':')) === b.slice(0, b.lastIndexOf(':'))

type Paged = { site?: string | null; bundleId?: string; appName?: string }

/** Whether this window has tabs, also in a browser whose tabs the helper gives no number. */
export const hasTabs = ({ site, bundleId, appName }: Paged) =>
  !!site || [bundleId, appName].some((name) => !!name && isBrowser(name))

/** Whether this is still the tab where a password was typed. One that is not known is not the same. */
export const keptTab = (window: Paged, before?: string, now?: string) =>
  before || now || hasTabs(window) ? sameTab(before, now) : true

const sameField = (a: WorkStep, b: WorkStep) =>
  a.selector?.role === b.selector?.role && a.selector?.redactedLabel === b.selector?.redactedLabel

/** A send that names someone or is called a message: any other may be the button of a form. */
export const isMessage = (send?: WorkStep) => !!send?.recipient || send?.mark?.what === 'message'

/**
 * A send refused for who it goes to, when it names someone or is called a message, leaves nothing
 * of what was typed to send it again as a form. A form held back for a pause says so.
 */
export function refusedSend(
  job: {
    tabs?: Tabs
    steps: readonly WorkStep[]
    grant: { generation: number }
    report: WorkReport
  },
  index: number,
) {
  const send = job.steps.slice(index).find(({ ends }) => ends === 'send')
  const wrote = job.tabs?.wrote

  if (isMessage(send)) delete job.tabs?.wrote
  else if (send?.mark?.what === 'form' && wrote)
    if (wrote.paused || wrote.generation !== job.grant.generation)
      job.report.fieldsBeforePause = true

  return 'recipient_unknown' as const
}

/** The page as read after a call: its title may change, but not its site or the window it is in. */
const placed = (wrote: Wrote | undefined, window: StepWindow, tab: string | undefined) =>
  wrote &&
  sameTab(wrote.tab, tab) &&
  (!wrote.window || (sameWindow(wrote.window, window) && wrote.window.site === window.site))
    ? { ...wrote, window }
    : wrote

const scrolls = ({ step, direct }: WorkStep) =>
  step?.action === 'scroll' || direct?.action === 'window_scroll'

const pressesOnly = ({ ends, step }: WorkStep) =>
  !ends && step?.action === 'click' && step.args.button !== 'right' && !step.args.to

/** A click on a radio button or a box to tick, or so its role says: a tab is drawn as one. */
export const isPick = (step: WorkStep) =>
  pressesOnly(step) && /^AX(?:RadioButton|CheckBox)$/u.test(step.selector?.role ?? '')

/**
 * It only scrolls, chooses an option of the form or sends away a notice over it. What was typed is read back before the form
 * goes, so a page that changed with it still sends nothing.
 */
export const staysInForm = (step: WorkStep) =>
  scrolls(step) ||
  isPick(step) ||
  (pressesOnly(step) && step.selector?.role === 'AXButton' && putsOff(step.selector.redactedLabel))

function adding(wrote: Wrote | undefined, field: WorkStep, tab: string, generation: number): Wrote {
  const here = sameTab(wrote?.tab, tab) ? wrote : undefined
  const same = here?.generation === generation ? here : undefined
  const others = same?.fields.filter((one) => !sameField(one, field)) ?? []
  const paused = !!here && (!same || !!same.paused)

  return { ...same, tab, generation, fields: [...others, field], paused }
}

/** After a step went out. A scroll changes no tab, so it also holds the one seen before it. */
export function heldTabs(
  step: WorkStep,
  at: string | undefined,
  tabs: Tabs = {},
  { ok }: { ok: boolean },
  generation: number,
): Tabs {
  // Text in doubt, or in a tab with no number, leaves nothing to count on.
  if (step.step?.action === 'type_text')
    return {
      typed: at,
      hold: at,
      wrote: ok && at ? adding(tabs.wrote, step, at, generation) : undefined,
      picks: tabs.picks,
    }
  if (!staysInForm(step)) return { moved: true }
  const pick = isPick(step) ? [step] : []
  const wrote = tabs.wrote && { ...tabs.wrote, picks: [...(tabs.wrote.picks ?? []), ...pick] }
  const picks = tabs.wrote ? tabs.picks : [...(tabs.picks ?? []), ...pick]

  if (step.direct?.action !== 'window_scroll') return { moved: true, wrote, picks }

  return { typed: tabs.typed, seen: tabs.seen, hold: tabs.typed ?? tabs.seen, wrote, picks }
}

/** What was shown, as where the next steps start: the text typed stays out of it. */
export function placeFrom(shown: Shown & { wrote?: Wrote; picks?: WorkStep[] }): Shown {
  const place = { ...shown, exact: !!shown.tab && shown.exact !== false }

  delete place.wrote
  delete place.picks

  return place
}

/**
 * Whether the button of a form has its fields from earlier calls: the page they were typed in, only
 * scrolled or chosen in since, told apart from a message as in one call, and each still showing that
 * text. A yes marks what was shown, so that the fields are read again after the count.
 */
export async function filled(
  shown: { tab?: string; wrote?: Wrote; picks?: WorkStep[]; reread?: boolean } | null,
  sight: Sight,
  steps: readonly WorkStep[],
  index: number,
  drafts: Drafts,
) {
  const wrote = shown?.wrote
  const before = steps.slice(0, index)
  const end = steps.findIndex((step, at) => at >= index && step.step?.action !== 'type_text')

  console.log('FILLED', JSON.stringify({ shown: !!shown, shownTab: shown?.tab, wrote: !!wrote, campos: wrote?.fields.length, janela: !!wrote?.window, pausa: wrote?.paused, page: sight.page, site: sight.window.site, antes: wrote?.window?.site, mesma: !!wrote?.window && sameSurface(wrote.window, sight.window), aba: sight.tab, abaAntes: wrote?.tab }))

  if (
    !wrote?.window ||
    wrote.paused ||
    !sight.page ||
    !sight.window.site ||
    wrote.window.site !== sight.window.site ||
    !sameSurface(wrote.window, sight.window) ||
    !sameTab(wrote.tab, sight.tab) ||
    !before.every((step) => step.step?.action === 'type_text' || staysInForm(step)) ||
    (steps[end]?.step?.action !== 'click' && steps[end - 1]?.step?.action !== 'type_text')
  )
    return false
  const earlier = wrote.fields.filter((one) => !before.some((step) => sameField(one, step)))
  const form = recipientOf([...earlier, ...steps], earlier.length + index, drafts, sight)
  const typed = [...earlier, ...steps.slice(0, end)].filter((step) => isField(step, sight.own))
  const others = typed.filter((step) => !isBody(step))

  const holds =
    !!form?.form &&
    // A text and one more field may be a conversation and its list, or a reply and its subject.
    (others.length === typed.length || others.some((step) => !sameField(step, others[0]!))) &&
    form.name === null &&
    (!form.pair || form.pair === sight.pair) &&
    !!(await sight.holds?.(earlier, wrote.generation))

  if (holds) shown!.reread = true

  return holds
}

/**
 * What the steps leave on screen, for the next call to go on from: in the tab held, when another is
 * in front. With none, what is in front is what was shown. After `target_changed` the Agent knows
 * to look again, so the next call goes on from there.
 */
export function shownAfter(
  sight: Sight,
  { turnId, tabs = {}, report }: { turnId: string; tabs?: Tabs; report: Pick<WorkReport, 'steps'> },
  form: string | null,
) {
  const { window, content, tab, longer, unnamedButtons, beside } = sight
  const told = report.steps.at(-1)?.reason === 'target_changed'
  const kept = !told && otherTab(tabs.hold, tab) ? tabs.hold : tab
  const typed = tabs.typed && kept
  const seen = tabs.moved ? undefined : kept
  const wrote = placed(tabs.wrote, window, tab)
  // A long page has no form to compare: until a text is typed on it, its content with Safari's own
  // buttons unnamed stands for it.
  const kind = form ?? (!longer || tabs.wrote || tabs.typed ? null : (unnamedButtons ?? null))
  const place = {
    window,
    content,
    beside,
    form: kind,
    tab: kept,
    exact: !told,
    wrote,
    picks: tabs.picks,
    reread: false,
  }

  return { turnId, place, sight, tabs: { typed, hold: typed, seen, wrote, picks: tabs.picks } }
}
