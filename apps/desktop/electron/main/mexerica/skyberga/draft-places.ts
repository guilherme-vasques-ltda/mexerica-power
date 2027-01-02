// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Where the text that was written and not sent is. A text is where it was typed: what one request
// left in an app is not a message in another, where the person is by the next request.
export type Places = ReadonlySet<string | null>
/**
 * Where the steps are, and the places left with text that was not sent. Among those, `addressed` has
 * where it was written who a text is for, and `written` where the text of a message was. `typed`:
 * the sites where text was written, '' for one not known. `emptied`: one of them was opened after.
 * `reopened`: some site was, which may lead to one of them.
 * `site`: that of the page in front. `opened`: the one asked for, while nothing but typing was
 * done since, as an address may lead to another.
 * `front`: the app the steps are really in, as the system names it, while that is known: a step
 * that is not typing may lead to another. `seen`: the places each such app was in front as, by
 * whatever name the steps gave it, the last one at the end.
 * `astray`: text was written in a named place with its app not known, so `seen` may not have it.
 */
export type Drafts = {
  at: string | null
  waiting: Places
  addressed: Places
  written: Places
  typed?: ReadonlySet<string>
  emptied?: boolean
  reopened?: boolean
  site?: string | null
  opened?: string
  front?: string
  seen?: ReadonlyMap<string, readonly string[]>
  astray?: boolean
  /** The box that looks for a word was just opened by its shortcut, and only text went to it. */
  finding?: boolean
}
export const NO_DRAFTS: Drafts = {
  at: null,
  waiting: new Set(),
  addressed: new Set(),
  written: new Set(),
}
/** A page just opened. Its name cannot be mixed up with one of an app. */
export const PAGE = 'url:'
/** Written with no app named, in this app, for the request being done: the steps may go anywhere. */
export const FRONT = 'front:'
/** Written so for an earlier request: it stayed in that app. */
const LEFT = 'left:'
/** Written with no app named. Null: nobody knows in which. */
const loose = (place: string | null) =>
  place === null || place.startsWith(FRONT) || place.startsWith(LEFT)

/** `drafts` with the app that is in front by now, when the system says which. */
export const inFront = (drafts: Drafts, front?: string): Drafts => ({
  ...drafts,
  front: process.env.MEXERICA_BENCH_OFF?.includes('place') ? undefined : front,
})
/**
 * What a new request of the person starts with: the drafts, not what was done to a page. The person
 * may be in another app by then. The steps start with no place named, as the app in front tells
 * what is there, and the text written with no app named stays in the app it was written in.
 */
export function newRequest(drafts: Drafts): Drafts {
  const { front, astray, waiting, addressed, written } = drafts
  const left = (places: Places) =>
    new Set(
      [...places].map((place) =>
        place?.startsWith(FRONT) ? LEFT + place.slice(FRONT.length) : place,
      ),
    )

  return {
    ...drafts,
    ...(front && !astray && { at: null }),
    waiting: left(waiting),
    addressed: left(addressed),
    written: left(written),
    typed: undefined,
    emptied: false,
    reopened: false,
    finding: false,
  }
}

/** `drafts` with nothing left in the places of `gone`: null is all with no app named. */
export function without(drafts: Drafts, ...gone: (string | null)[]): Drafts {
  const went = (place: string | null) => gone.includes(loose(place) ? null : place)
  const left = (places: Places) => new Set([...places].filter((place) => !went(place)))
  const { waiting, addressed, written } = drafts

  return { ...drafts, waiting: left(waiting), addressed: left(addressed), written: left(written) }
}

/**
 * Whether one of `places` is where the steps are. One written before any app was named may be in
 * any of them. What an earlier request left in an app is only there, and so not in the one in
 * front when that is known to be another and the steps named none.
 */
function here(places: Places, { at, front, seen }: Drafts) {
  // The app really in front counts by every place it was in front as, whatever the steps named.
  if (front && seen?.get(front)?.some((place) => places.has(place))) return true
  if (at === PAGE) return places.has(PAGE)
  // No place named and the app not known: the text may be right there.
  if (at === null && !front) return places.size > 0
  const away = (place: string | null) =>
    at === null && !!front && !!place?.startsWith(LEFT) && place !== LEFT + front

  return [...places].some((place) => (place === at || loose(place)) && !away(place))
}

/** Whether there is text to send here. */
export const hasDraft = (drafts: Drafts) => here(drafts.waiting, drafts)

/** Whether the text of a message was written here, and not only the fields of a form. */
export const hasBody = (drafts: Drafts) => here(drafts.written, drafts)

/** Who it is for and the text are both written: a message, whatever it is called. */
export const hasMessage = (drafts: Drafts) =>
  here(drafts.addressed, drafts) && here(drafts.written, drafts)
