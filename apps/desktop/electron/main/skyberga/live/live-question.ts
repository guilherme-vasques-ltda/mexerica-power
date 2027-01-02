// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The question on the bar while Live is on: what Live does itself is asked too, and what the person
// says aloud refuses it or changes it. A yes is a click or in writing: this microphone is open to
// any voice in the room.
import { createAddressed } from '../../mexerica/skyberga/addressed.ts'
import { previewLocked } from '../../mexerica/skyberga/preview-lock.ts'
import {
  keyThatEnds,
  keyThatPays,
  leftButton,
  nameAt,
  pressesKey,
} from '../../mexerica/skyberga/approve-step.ts'
import { aimKey } from '../../mexerica/skyberga/aim.ts'
import { questionOf } from '../../mexerica/skyberga/step-activity.ts'
import { mayPay } from '../../mexerica/skyberga/form-buttons.ts'
import { keyInNotice, writesAt } from '../../mexerica/skyberga/notice-press.ts'
import { askShowing, NOT_READ } from '../../mexerica/skyberga/message-text.ts'
import { isBrowser, NO_DRAFTS } from '../../mexerica/skyberga/recipient.ts'
import { fieldInFocus } from '../../mexerica/skyberga/return-question.ts'
import {
  isCalendar,
  readWorkSteps,
  returns,
  sendsOnReturn,
} from '../../mexerica/skyberga/work-step.ts'
import { sameSurface } from '../../mexerica/skyberga/surface-policy.ts'
import { refused } from './live-transport.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { AxFacts } from '../../mexerica/skyberga/confirm-policy.ts'
import type { SkybergaHold } from '../../mexerica/skyberga/hold.ts'
import type { LiveDirectStep, StillThere } from '../../mexerica/skyberga/live-actions.ts'
import type { MessageShown } from '../../mexerica/skyberga/message-text.ts'
import type { Sight, StepWindow } from '../../mexerica/skyberga/window-view.ts'
import type { WorkStep } from '../../mexerica/skyberga/work-step.ts'
import type { Speaker, ToolOutcome } from './live-transport.ts'

/** "Yes" may be the start of "yes, but to Bia": it is read once nothing else was said. */
const SETTLE_MS = 900

type Direct = (
  step: LiveDirectStep,
  grant: SkybergaGrant,
  signal: AbortSignal,
  there?: StillThere,
) => Promise<ToolOutcome>

const sameButton = (a: AxFacts | null, b: AxFacts | null) =>
  a !== null && b !== null && a.role === b.role && nameAt(a) === nameAt(b)

export function createLiveQuestion(
  hold: Pick<SkybergaHold, 'wait' | 'hear' | 'current' | 'subscribe'>,
  front: () => StepWindow | null,
  focus: (window: StepWindow) => AxFacts | null,
  settleMs = SETTLE_MS,
  locked = previewLocked,
  message: (
    window: StepWindow,
    byKey: boolean,
    grant: SkybergaGrant,
    signal: AbortSignal,
  ) => Promise<MessageShown> = async () => NOT_READ,
  /** Who the message in that window was written to. */
  addressed: Pick<ReturnType<typeof createAddressed>, 'at' | 'sent'> = createAddressed(),
  /** What the window shows, read only for a key on a button of a page or in a notice. */
  page: {
    look: (grant: SkybergaGrant, signal: AbortSignal) => Promise<Sight | null>
    /** Whether the person asked to buy or pay. */
    mayPay: () => boolean
  } | null = null,
) {
  let line = ''
  /** What was already said when the question came up is no answer to it. */
  let before = ''
  let asked: string | undefined
  let typed: WorkStep | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const off = hold.subscribe((question) => {
    if (question?.id === asked) return
    asked = question?.id
    before = line
    clearTimeout(timer)
  })

  return {
    asking: () => hold.current() !== null,
    hear(speaker: Speaker, text: string) {
      if (speaker !== 'user') return
      line = text
      const id = hold.current()?.id
      const said = (before && text.startsWith(before) ? text.slice(before.length) : text).trim()

      if (!id || !said) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (hold.current()?.id !== id) return
        hold.hear(said, null)
        before = line
      }, settleMs)
    },
    /** Live wrote in a field: a Return right after it may send it. */
    typed(role: string, label: string, text: string) {
      typed = readWorkSteps([{ action: 'type', role, label, text }])?.[0] ?? null

      return typed
    },
    guard:
      (direct: Direct): Direct =>
      async (action, grant, signal) => {
        const read = readWorkSteps([action])?.[0]
        let window = front()
        const ending = (field: WorkStep | null) => {
          // What the window has is not read here, and a Return in an event may invite its guests.
          const app = isCalendar(window?.bundleId) ? '' : window?.bundleId
          const step = read && sendsOnReturn(field ? [field, read] : [read], NO_DRAFTS, app).at(-1)

          return step?.ends ? step : null
        }
        const field = window && returns(action) ? fieldInFocus(focus(window)) : null
        const on = window && action.action === 'keys' ? focus(window) : null
        const inPage = isBrowser(window?.bundleId ?? '')
        const pays = (at: AxFacts | null) =>
          page && read && inPage ? keyThatPays(read, at, () => page.look(grant, signal)) : null
        const inNotice = async () =>
          page && read && pressesKey(read) && !(on && writesAt(on, inPage))
            ? keyInNotice(read, on, await page.look(grant, signal))
            : null
        const paying = await pays(on)
        const answers = paying ? null : await inNotice()

        if (paying === 'unclear' || (answers && !answers.step)) return refused('target_changed')
        let step =
          paying ?? answers?.step ?? (read && keyThatEnds(read, on)) ?? ending(field ?? typed)

        if (action.action !== 'window_scroll') typed = null
        if (!step) {
          const there: StillThere = async () => true
          let late: AxFacts | null = null

          there.asks = (surface, facts) => {
            window = surface
            step =
              (read && keyThatEnds(read, facts)) ??
              (returns(action) ? ending(fieldInFocus(facts)) : null)
            // The cursor is known only now, or has moved, and the page was not read for it.
            if (
              !step &&
              page &&
              facts &&
              !sameButton(on, facts) &&
              mayPay(facts.role, nameAt(facts))
            )
              late = facts

            return step !== null || late !== null
          }
          const outcome = await direct(action, grant, signal, there)

          if (late) {
            const button = late as AxFacts
            const paying = await pays(button)

            if (paying === 'unclear') return refused('target_changed')
            if (!paying) {
              const still: StillThere = async () => true

              // Reading the page took time, and only this button was found to need no question.
              still.asks = (now, facts) =>
                !window || !sameSurface(now, window) || !sameButton(button, facts)

              return direct(action, grant, signal, still)
            }
            step = paying
          }
          if (!step) return outcome
        }
        if (locked()) return refused('locked')
        const at = window
        const byKey = step.under === undefined
        const question = questionOf(step, {
          window: at ?? undefined,
          body: true,
          people: (sure) => (at ? addressed.at(at, sure) : []),
        })

        if (question.kind === 'pay' && page?.mayPay() === false) return refused('locked')
        const held = await askShowing(
          question,
          async () => (at ? message(at, byKey, grant, signal) : NOT_READ),
          (shown) => hold.wait(grant, shown, signal),
        )

        if (held === 'changed') return refused('target_changed')
        if (held === 'partial') return refused('locked')
        if (held === null || typeof held === 'string')
          return refused(held === 'interrupted' || held === null ? 'live_paused' : 'cancelled')

        const asked = step

        if (at && question.kind === 'send') addressed.sent(at, false)
        if (asked.aim && asked.ends === 'delete') {
          const { role, name } = asked.aim
          const aim = (await page?.look(held.grant, signal))?.aim?.(role, name)

          if (!aim || aim === 'many' || aimKey(aim) !== aimKey(asked.aim))
            return refused('target_changed')
        }

        // The yes was for that window and button, and for none that came in their place meanwhile.
        return direct(
          action,
          held.grant,
          signal,
          async (now) =>
            window !== null &&
            sameSurface(now, window) &&
            (asked.under === undefined || !leftButton(asked, focus(window))),
        )
      },
    dispose() {
      clearTimeout(timer)
      off()
    },
  }
}
