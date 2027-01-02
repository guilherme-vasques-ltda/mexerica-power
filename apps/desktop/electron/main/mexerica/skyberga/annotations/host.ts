// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { sanitizeInkText } from '../../../../../../../packages/skyberga/src/ink.ts'
import { isWatchLine } from '../../../../../../../packages/skyberga/src/watch.ts'
import { pointAtText } from '../point-text.ts'
import { sameSurface } from '../safety-gate.ts'
import { effectiveQuickSettings } from '../settings-wire.ts'

import { explanationInEnglish, explainOnScreen, spokenSteps } from './explain.ts'
import { annotationIntent, whereMayContinue } from './intent.ts'
import { explanationSteps, pointLabels, textMark } from './layout.ts'
import { noteTarget } from './note-target.ts'

import type { createDesktopSession } from '../desktop-session.ts'
import type { QuickRunResult } from '../quick-runner-types.ts'
import type { Speech } from './narration.ts'

type Core = NonNullable<ReturnType<typeof createDesktopSession>> & {
  speech?: Speech
}
const cause = { handled: true, ok: false, intent: 'point', error: 'quick_unsupported' } as const
const drawn = { handled: true, ok: true, intent: 'point' } as const
const literal = (text: string) =>
  Array.from(text).length <= 100 &&
  isWatchLine(text.replace(/[\u200c\u200d]/gu, '')) &&
  sanitizeInkText(text, false) === text

export async function onAnnotation(
  core: Core,
  input: string,
  { signal: cancellation, before }: { signal?: AbortSignal; before?: () => void } = {},
): Promise<Extract<QuickRunResult, { handled: true }> | null> {
  if (process.platform !== 'darwin') return null
  const intent = annotationIntent(input)

  if (!intent) return null
  const failure =
    intent.kind === 'explain' ? ({ ...cause, error: 'quick_screen_unreadable' } as const) : cause
  const miss = intent.kind === 'point' && whereMayContinue(input) ? null : failure

  if (cancellation?.aborted) return cause
  before?.()
  if (intent.kind === 'clear') {
    await core.ink.clear('user')

    return { handled: true, ok: true, intent: 'clear' }
  }
  if (intent.kind === 'unsupported') return cause
  const grant = core.controller.grant()
  const allowed = () => {
    const quick = effectiveQuickSettings(core.values())

    return (
      grant &&
      grant.mode !== 'background' &&
      quick.enabled &&
      (quick.ink || intent.kind === 'explain') &&
      !cancellation?.aborted &&
      !core.hold.current() &&
      core.current(grant)
    )
  }

  if (!grant || !allowed()) return miss
  const sessionSignal = core.controller.signalFor(grant)

  if (!sessionSignal) return miss
  const signal = cancellation ? AbortSignal.any([cancellation, sessionSignal]) : sessionSignal
  const seen = await core.lookInFront(signal)

  if (!seen || !allowed()) return miss
  const gate = core.runtime.checkCapture(grant, seen)

  if (gate.kind !== 'allowed') return miss
  const target = { appPid: gate.surface.appPid, windowId: gate.surface.windowId }
  const read = () => core.driver.snapshot({ grant, target }, signal)
  const snapshot = await read()
  const fresh = await core.lookInFront(signal)

  if (
    !snapshot ||
    snapshot.cut ||
    !fresh ||
    !allowed() ||
    !sameSurface(gate.surface, fresh) ||
    snapshot.surfaceIdentity !== fresh.identity ||
    snapshot.nodes.some(({ role }) => /secure|password/i.test(role))
  )
    return miss
  if (intent.kind === 'point' || intent.kind === 'point-note') {
    if (intent.kind === 'point-note' && !literal(intent.text)) return cause

    return (await pointAtText(core, intent.kind === 'point-note' ? intent.point : input, {
      allowed: () => Boolean(allowed()),
      expected: gate.surface,
      frame: snapshot.windowFrame,
      labels: pointLabels(snapshot),
      hud: core.annotationHudBounds,
      note: intent.kind === 'point-note' ? intent.text : undefined,
    }))
      ? drawn
      : miss
  }
  if (intent.kind === 'explain' && !effectiveQuickSettings(core.values()).ink) {
    if (cancellation) return cause
    const steps = explanationSteps(snapshot, snapshot.windowFrame)
    const answer = spokenSteps(steps, explanationInEnglish(input)).join('\n\n')

    if (!answer) return failure
    const answered = core.chat.localAnswer(
      answer,
      AbortSignal.any([signal, AbortSignal.timeout(6000)]),
    )

    return answered ? drawn : failure
  }
  const turnId = randomUUID()
  const ticket = await core.ink.issue(grant, turnId, intent.kind === 'write' ? 'written' : 'guide')

  if (ticket?.windowId !== target.windowId || !allowed()) return failure
  const hud = core.annotationHudBounds()

  if (intent.kind === 'explain') {
    const explained = await explainOnScreen({
      ink: core.ink,
      speech: cancellation ? undefined : core.speech,
      turn: turnId,
      grant,
      input,
      steps: explanationSteps(snapshot, ticket.frameSize, hud),
      ticket,
      allowed: () => Boolean(allowed()),
      signal,
      reply: cancellation ? undefined : (text, lifetime) => core.chat.localAnswer(text, lifetime),
    })

    return explained ? drawn : failure
  }
  if (!('text' in intent)) return cause
  const { text } = intent

  if (!literal(text)) return cause
  const anchor = await noteTarget({
    core,
    window: gate.surface,
    snapshot,
    signal,
    allowed: () => Boolean(allowed()),
    text,
    near: intent.near,
  })

  let placement = snapshot

  if (intent.near && anchor) {
    const latest = await read()
    const current = await core.lookInFront(signal)

    if (
      !latest ||
      latest.cut ||
      !current ||
      !allowed() ||
      !sameSurface(gate.surface, current) ||
      !isDeepStrictEqual(latest.windowFrame, snapshot.windowFrame) ||
      !isDeepStrictEqual(current.windowFrame, snapshot.windowFrame) ||
      latest.surfaceIdentity !== snapshot.surfaceIdentity ||
      latest.nodes.some(({ role }) => /secure|password/i.test(role))
    )
      return cause
    placement = latest
  }
  const ops =
    anchor === null
      ? []
      : textMark(text, placement, ticket.frameSize, core.annotationHudBounds(), anchor)

  if (!ops.length) return cause
  const result = await core.ink.submit({ ...ticket, ops }, grant, turnId, 6000)

  return result.ok && result.drawnIds.length ? drawn : cause
}
