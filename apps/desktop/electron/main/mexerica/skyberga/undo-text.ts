// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 366] -- What was written and the way back to it are kept in one place. */
// What a field said before Skyberga wrote in it, so that "undo" can put it back with no model. The
// texts stay in this process, for ten minutes at most, and never reach a log, the server or the AI.
import { ordinaryOrigin } from './browser-page.ts'
import { confirmReason } from './confirm-policy.ts'
import { unseenIn } from './document-text.ts'
import { askField, READ_MS, sameField, spareReader } from './field-reader.ts'
import { movesCursor } from './live-keys.ts'
import { textFingerprint } from './step-draft.ts'
import { namesSecret } from './saved/secrets.ts'
import { otherTab, tabOf } from './step-tab.ts'
import { isShellSurface } from './surface-policy.ts'
import { changed, cutShort, shows, stretch } from './text-change.ts'

import type { createActionRunner } from './action-runner.ts'
import type { desktopDriver } from './driver.ts'
import type { Field, Part } from './field-reader.ts'
import type { PutBackInput, WindowInput } from './live-keys.ts'
import type { QuickInputOutcome } from './quick-input.ts'
import type { WindowAddress } from './safety-gate.ts'
import type { Sample } from './surface-look.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

export const KEEP_MS = 10 * 60_000
/** What the executor writes at once. */
const MAX_BACK = 4096
const MAX_KEPT = 20
/** Keys that change what is written. Steps send words as text, never letter by letter. */
const EDITS = /^(?:(?:cmd|opt|shift)\+)*(?:delete|backspace|forwarddelete)$|^cmd\+[xv]$/
/** What is used while a form is filled. Anything else pressed may have sent what was written. */
const FILLS = /^AX(?:TextField|TextArea|ComboBox|CheckBox|RadioButton)$/
const STAYS = /^(?:(?:shift\+)?tab|cmd\+s)$/

type Seen = Field & { text: string; tab?: string }
type Kept = WindowAddress &
  Field & {
    sessionId: string
    before: string
    after: string
    tab?: string
    since: number
    /** The Agent knows all that is there, as it saw or wrote every word. */
    known: boolean
  }
type Rest<T> = T extends [unknown, ...infer R] ? R : never
type Driver = Pick<
  ReturnType<typeof desktopDriver>,
  'prepare' | 'prepareQuickInput' | 'preparePutBack'
>
type Prepare = Parameters<typeof createActionRunner>[0]['prepare']
export type PutBack = 'done' | 'none' | 'changed' | 'unsure'

export function createUndoText(
  driver: Driver,
  deps: {
    /** Left out where the helper of this computer cannot read a field. */
    executable?: string
    look: (signal: AbortSignal, target?: WindowAddress) => Promise<Sample | null>
    grant: () => SkybergaGrant | null
    ask?: typeof askField
    spare?: Pick<typeof spareReader, 'keep' | 'drop'>
    now?: () => number
  },
) {
  const { executable, look, grant, ask = askField, spare = spareReader } = deps
  const { now = () => performance.now() } = deps
  let kept: Kept[] = []
  let last = -Infinity
  /** What an undo writes is not one more thing to undo. */
  let undoing = false
  /** The reading after a step. The next step waits for it, and the one that made it does not. */
  let settling: Promise<void> = Promise.resolve()
  /** Why the last replacement was refused, when the Agent has to be told. */
  let refusal: ReturnType<typeof unseenIn> = null
  /** What the fields of each window said in the last screen that the Agent got. */
  const shown = new Map<string, string[]>()
  const windowKey = ({ appPid, windowId }: WindowAddress) => `${String(appPid)}:${String(windowId)}`

  async function field(
    target: WindowAddress,
    signal: AbortSignal,
    where: Partial<Field> & { part?: Part },
  ) {
    const seen = executable && grant()?.mode === 'act' ? await look(signal) : null

    if (!seen || !executable || seen.windowId !== target.windowId) return null
    if (seen.appPid !== target.appPid || isShellSurface(seen)) return null
    const { appPid: pid, windowId, startTime, appName, bundleId, windowTitle } = seen
    const url = ordinaryOrigin(seen.pages)
    const answer = await ask(
      executable,
      { pid, startTime, windowId, ...where },
      ({ role, names }) =>
        !confirmReason({ appName, bundleId, windowTitle, url, role, label: names }) &&
        !names.some((name) => namesSecret(name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'))),
      signal,
    )

    if (grant()) spare.keep(executable)

    return answer && { ...answer, tab: tabOf(seen) }
  }

  const read = async (target: WindowAddress, signal: AbortSignal, where: Partial<Field> = {}) => {
    const seen = await field(target, signal, where).catch(() => null)

    return seen?.text === undefined ? null : (seen as Seen)
  }

  /** With the last change unknown, an earlier one is not what "undo" is about. */
  const forget = () => {
    kept = []
  }

  /** Why the Agent may not write over this text. Null when it knows all that is there. */
  function unknownTo(target: WindowAddress, is: Seen, wanted: string) {
    const own = (one: Kept) =>
      one.known &&
      one.after === is.text &&
      one.windowId === target.windowId &&
      one.appPid === target.appPid &&
      !otherTab(one.tab, is.tab) &&
      sameField(one, is)

    return !is.text.trim() || kept.some(own)
      ? null
      : unseenIn(is.text, wanted, shown.get(windowKey(target)) ?? [])
  }

  function keep(target: WindowAddress, sessionId: string, was: Seen, is: Seen, whole?: string) {
    const before = kept.at(-1)
    const again =
      before?.sessionId === sessionId &&
      before.windowId === target.windowId &&
      before.appPid === target.appPid &&
      before.after === was.text &&
      !otherTab(before.tab, was.tab) &&
      sameField(before, was)
    const from = again ? before.before : was.text
    const since = again ? before.since : now()
    const known = is.text === whole || unknownTo(target, was, '') === null

    if (again) kept = kept.slice(0, -1)
    if (from === is.text) return
    if (changed(from, is.text).old.length > MAX_BACK) return forget()
    const { appPid, windowId } = target
    const { role, bounds, text: after, tab } = is
    const entry = {
      appPid,
      windowId,
      sessionId,
      role,
      bounds,
      tab,
      before: from,
      after,
      since,
      known,
    }

    kept = [...kept, entry].slice(-MAX_KEPT)
    setTimeout(
      () => {
        kept = kept.filter((one) => one !== entry)
      },
      since + KEEP_MS - now(),
    ).unref?.()
  }

  /** What was written there may be gone by now: it is not put back after a send. */
  function pressed(target: WindowAddress, result: unknown) {
    if (result === 'not_dispatched') return
    last = now()
    kept = kept.filter((one) => one.windowId !== target.windowId || one.appPid !== target.appPid)
  }

  /**
   * Reads the field again once the step is over, without holding it. The page may have moved, and
   * another field be where that one was: what is kept has the words `typed`, or the cursor.
   */
  function after(
    target: WindowAddress,
    was: Seen | null,
    result: unknown,
    typed?: string,
    part?: Part,
  ) {
    if (result === 'not_dispatched') return
    last = now()
    const sessionId = grant()?.sessionId

    if (!was || !sessionId) return forget()
    const { role, bounds } = was
    const where = typed === undefined ? {} : { role, bounds }
    const same = (is: Seen) =>
      typed === undefined
        ? sameField(was, is)
        : shows(is.text, typed) ||
          (!!part && sameField(was, is) && cutShort(was.text, typed, part, is.text))
    const signal = AbortSignal.timeout(2 * READ_MS)

    settling = (async () => {
      let is = await read(target, signal, where)

      if (is?.text === was.text) {
        await new Promise((resolve) => setTimeout(resolve, 120))
        is = await read(target, signal, where)
      }
      if (is && same(is) && grant()?.sessionId === sessionId)
        keep(target, sessionId, was, is, part && typed)
      else forget()
    })()
  }

  return {
    /**
     * As the driver's, with the field read beside it. A field that cannot be read is written all the
     * same, but never replaced: nothing could put its text back.
     */
    prepare: (async (...args) => {
      const [intent, call, signal, expiresAt, identity, draft, drop, held] = args
      const { target } = intent

      await settling
      const writes = intent.action === 'type_text' && !intent.browser
      const reading = writes
        ? read(target, signal, { role: target.semantic.role, bounds: target.bounds })
        : null
      let part: Part | undefined

      refusal = null
      // The helper of Windows replaces by itself.
      if (writes && intent.args.replace && executable) {
        const is = await reading

        if (!is) return null
        refusal = unknownTo(target, is, intent.args.text)
        if (refusal) return null
        part = { ...stretch(is.text, intent.args.text), whole: textFingerprint(is.text) }
      }
      const [was, job] = await Promise.all([
        reading,
        driver.prepare(intent, call, signal, expiresAt, identity, draft, drop, held, part),
      ])

      return (
        job && {
          ...job,
          async write(allowed: () => boolean) {
            const result = await job.write(allowed)

            if (writes) after(target, was, result, intent.args.text, part)
            else if (intent.action === 'click' && !FILLS.test(target.semantic.role))
              pressed(target, result)

            return result
          },
        }
      )
    }) as Prepare,
    async prepareQuickInput(
      input: WindowInput | PutBackInput,
      ...rest: Rest<Parameters<Driver['prepareQuickInput']>>
    ) {
      const [target, signal] = rest

      if (input.action === 'put_back')
        return undoing ? driver.preparePutBack(input, target, signal) : null
      const keys = input.action === 'live_keys' ? input.keys : null
      const edits = keys !== null && EDITS.test(keys)

      await settling
      const [was, job] = await Promise.all([
        edits ? read(target, signal) : null,
        driver.prepareQuickInput(input, ...rest),
      ])
      const presses =
        input.action === 'menu' ||
        input.action === 'click_seen' ||
        input.action === 'name_text' ||
        (keys !== null && !movesCursor(keys) && !STAYS.test(keys))

      return (
        job && {
          ...job,
          async send() {
            const result = await job.send()

            if (edits) after(target, was, result)
            else if (presses) pressed(target, result)

            return result
          },
        }
      )
    },
    refusal: () => refusal,
    /** The Agent gets this screen of a window. */
    told(target: WindowAddress, controls: readonly { text?: string }[]) {
      shown.set(
        windowKey(target),
        controls.flatMap(({ text }) => text ?? []),
      )
    },
    /** A session starts: the first field does not wait for the helper to open. */
    ready() {
      if (executable) spare.keep(executable)
    },
    /** When Skyberga last wrote or pressed something. */
    last: () => last,
    /** Forgets everything: the session is over. */
    clear() {
      forget()
      shown.clear()
      spare.drop()
      last = -Infinity
    },
    /**
     * Puts the last text back in the window in front, when its field is still as Skyberga left it. Null
     * when Skyberga did nothing lately: "undo" is then about what the person did in the app.
     */
    async putBack(
      signal: AbortSignal,
      write: (input: PutBackInput) => Promise<QuickInputOutcome>,
    ): Promise<PutBack | null> {
      if (!executable) return null
      await settling
      const sessionId = grant()?.sessionId
      const entry = kept.findLast((one) => one.sessionId === sessionId)

      if (!entry) return now() - last < KEEP_MS ? 'none' : null
      const front = await look(signal)

      if (
        !front ||
        entry.windowId !== front.windowId ||
        entry.appPid !== front.appPid ||
        otherTab(entry.tab, tabOf(front))
      )
        return 'changed'
      const { role, bounds, before } = entry
      const { at, length, old } = changed(before, entry.after)
      const chosen = { at, length, whole: textFingerprint(entry.after) }
      const select = async (where: Partial<Field>) =>
        (await field(entry, signal, { ...where, part: chosen }))?.selected === true

      if (!(await select({ role, bounds })) && !(await select({}))) return 'changed'
      undoing = true
      const sent = await write({ action: 'put_back', text: old, chosen }).finally(() => {
        undoing = false
      })

      if (sent === 'refused') return 'changed'
      kept = kept.filter((one) => one !== entry)
      for (const wait of [0, 120, 300]) {
        await new Promise((resolve) => setTimeout(resolve, wait))
        const is = await read(entry, signal)

        if (is?.text === before && sameField(entry, is)) return 'done'
      }

      return 'unsure'
    },
  }
}
