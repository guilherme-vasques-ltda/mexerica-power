// The two steps about what has no name: a picture of the window for the AI to look at, and the click on
// a place of it. Both are ordinary steps of a list, and the press goes out the way keys do.
import { isDeepStrictEqual } from 'node:util'

import { forBar } from '../amount.ts'

import { nearOf, riskAt, wordsNear } from './place-risk.ts'

import type { Bounds, SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { AxSnapshot } from '../ax-resolver.ts'
import type { SkybergaHold } from '../hold.ts'
import type { OcrLabel } from '../label-match.ts'
import type { LiveDirectResult } from '../live-direct-step.ts'
import type { QuickInputOutcome } from '../quick-input.ts'
import type { InputTarget } from '../step-tab.ts'
import type { createSeenConsent } from './consent.ts'
import type { createSeenPictures, SeenAt } from './pictures.ts'
import type { SeenInput } from './seen-input.ts'
import type { SmallPicture, WindowRead } from './take-picture.ts'

/** What of the picture is compared right before the press. */
const CROP = { width: 160, height: 120 }
/** In one request of the person. */
const MAX_CLICKS = 15

export type SeenStep =
  | { action: 'see_window' }
  | { action: 'click_seen'; picture: string; x: number; y: number; sees: string; risky: boolean }
type Deps = {
  pictures: ReturnType<typeof createSeenPictures>
  consent: Pick<ReturnType<typeof createSeenConsent>, 'answer' | 'remember'>
  hold: Pick<SkybergaHold, 'wait'>
  take: (
    grant: SkybergaGrant,
    turnId: string,
    signal: AbortSignal,
  ) => Promise<{ id: string; image: SmallPicture } | null>
  read: (grant: SkybergaGrant, signal: AbortSignal) => Promise<WindowRead | null>
  /** The words on the window, read on this computer. Null when they could not be. */
  words: (
    snapshot: AxSnapshot,
    near: Bounds,
    signal: AbortSignal,
  ) => Promise<readonly OcrLabel[] | null>
  /** A piece of the picture: whole for the comparison, and small for the bar. */
  cut: (
    bytes: Uint8Array,
    area: Bounds,
    piece: Bounds,
    at: SeenAt,
  ) => { png: string; shown: string } | null
  /** The ordinary click on what is at that place. */
  named: (
    at: SeenAt,
    read: WindowRead,
    grant: SkybergaGrant,
    turnId: string,
  ) => Promise<LiveDirectResult>
  send: (
    grant: SkybergaGrant,
    input: SeenInput,
    target: InputTarget,
    signal: AbortSignal,
  ) => Promise<QuickInputOutcome>
  /** Whether the last press changed the window around the place. */
  changed: () => boolean
}

const pieceAt = (area: Bounds, at: SeenAt): Bounds => {
  const width = Math.min(CROP.width, area.width)
  const height = Math.min(CROP.height, area.height)
  const along = (place: number, size: number, from: number, total: number) =>
    Math.round(Math.max(from, Math.min(place - size / 2, from + total - size)))

  return {
    x: along(at.x, width, area.x, area.width),
    y: along(at.y, height, area.y, area.height),
    width,
    height,
  }
}

export function createSeenFlow(deps: Deps) {
  let turn = ''
  let service = ''
  let clicks = 0
  let taken: { id: string; image: SmallPicture } | null = null
  /** The places pressed in this request, by what was in them. */
  let pressed: string[] = []

  deps.pictures.onDrop(() => {
    taken = null
  })

  async function see(grant: SkybergaGrant, signal: AbortSignal): Promise<LiveDirectResult> {
    deps.pictures.drop()
    if (grant.mode !== 'act') return 'act_only'
    const answer = service ? deps.consent.answer(service) : false

    if (answer === false) return 'locked'
    if (answer === null) {
      const before = await deps.read(grant, signal)

      if (!before) return signal.aborted ? 'live_paused' : 'protected_app'
      const held = await deps.hold.wait(
        grant,
        { kind: 'picture', what: 'other', to: forBar(before.snapshot.appName), service },
        signal,
      )

      if (held === 'cancelled') deps.consent.remember(service, false)
      if (!held || held === 'interrupted') return 'live_paused'
      if (held === 'cancelled' || held === 'notice_unavailable') return 'locked'
      deps.consent.remember(service, true)
      grant = held.grant
      // The question named this window, and answering takes a while.
      const after = await deps.read(grant, signal)

      if (!after) return signal.aborted ? 'live_paused' : 'protected_app'
      if (
        after.snapshot.surfaceIdentity !== before.snapshot.surfaceIdentity ||
        after.snapshot.site !== before.snapshot.site
      )
        return 'target_changed'
    }
    taken = await deps.take(grant, turn, signal)
    if (taken) return 'done'

    return signal.aborted ? 'live_paused' : 'protected_app'
  }

  async function click(
    step: Extract<SeenStep, { action: 'click_seen' }>,
    given: SkybergaGrant,
    signal: AbortSignal,
  ): Promise<LiveDirectResult> {
    let grant = given
    const spent = deps.pictures.spend(step.picture, step, grant, turn)

    taken = null
    if (!spent) return 'target_changed'
    const { picture, point } = spent

    try {
      if (clicks >= MAX_CLICKS) return 'locked'
      const same = async () => {
        const now = await deps.read(grant, signal)

        return now?.content === picture.content &&
          now.snapshot.tab === picture.tab &&
          isDeepStrictEqual(now.area, picture.area)
          ? now
          : null
      }
      const read = await same()

      if (!read) return signal.aborted ? 'live_paused' : 'target_changed'
      const words = await deps.words(read.snapshot, nearOf(point), signal)
      const risk = riskAt(read.snapshot, read.area, point, step, words)

      if (risk.kind === 'refused') return 'locked'
      if (risk.kind === 'named') return await deps.named(point, read, grant, turn)
      const piece = pieceAt(picture.area, point)
      const cut = deps.cut(picture.bytes, picture.area, piece, point)
      const mark = cut && `${String(Math.round(point.x))}:${String(Math.round(point.y))}:${cut.png}`

      if (!cut || !mark || pressed.includes(mark)) return 'target_changed'
      if (risk.kind !== 'clear') {
        const held = await deps.hold.wait(
          grant,
          { kind: risk.kind, what: 'other', to: null, crop: cut.shown },
          signal,
        )

        if (!held || held === 'interrupted') return 'live_paused'
        if (held === 'cancelled' || held === 'notice_unavailable') return 'locked'
        grant = held.grant
        // The yes was for what the bar showed, and answering takes a while.
        const after = await same()

        if (!after) return signal.aborted ? 'live_paused' : 'target_changed'
        const now = await deps.words(after.snapshot, nearOf(point), signal)

        if (wordsNear(now, point) !== wordsNear(words, point)) return 'target_changed'
      }
      clicks++
      const { pid: appPid, window_id: windowId, surfaceIdentity } = read.snapshot
      const outcome = await deps.send(
        grant,
        {
          action: 'click_seen',
          role: risk.role,
          bounds: { x: point.x - 0.5, y: point.y - 0.5, width: 1, height: 1 },
          seen: { area: piece, png: cut.png },
        },
        { appPid, windowId, surfaceIdentity },
        signal,
      )

      if (outcome === 'refused') return 'target_changed'
      pressed = [...pressed, mark]
      if (outcome === 'unknown') return 'unconfirmed'
      if (deps.changed()) return 'done'
      const after = await deps.read(grant, signal).catch(() => null)

      return after && after.content !== picture.content ? 'done' : 'unconfirmed'
    } finally {
      picture.bytes.fill(0)
    }
  }

  return {
    /** The service behind the AI that asks. Empty when it is not known: then no picture goes. */
    serves(by: string) {
      service = by
    },
    /** A new request of the person. */
    turn(id: string) {
      if (id === turn) return
      turn = id
      clicks = 0
      pressed = []
      deps.pictures.drop()
    },
    /** Any other step leaves the picture behind. */
    drop: deps.pictures.drop,
    run: (step: SeenStep, grant: SkybergaGrant, signal: AbortSignal) =>
      step.action === 'see_window' ? see(grant, signal) : click(step, grant, signal),
    /** The picture the last step took, while it is still good. */
    picture: () => (taken && deps.pictures.holds(taken.id) ? taken : null),
  }
}
