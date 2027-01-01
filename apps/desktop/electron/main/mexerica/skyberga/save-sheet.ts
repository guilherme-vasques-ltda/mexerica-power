// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { textFingerprint } from './step-draft.ts'
import { STEP_WATCH_MS, watchFor } from './step-evidence.ts'
import { asksForName } from './save-desktop.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'
import { sameSurface } from './safety-gate.ts'
import type { ToolOutcome } from '../../skyberga/live/live-transport.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import type { CaptureAdmission, WindowAddress } from './safety-gate.ts'
import type { StepWindow } from './window-view.ts'

type Save = { name: string; since?: number }
type Result = { sent: boolean; outcome: ToolOutcome; savedOnDesktop?: true }

export function fileMark(executor: string) {
  return (target: WindowAddress, signal: AbortSignal, save?: Save) =>
    new Promise<string | null>((resolve) => {
      const args = ['--written', String(target.appPid), String(target.windowId)]

      if (save) args.push(textFingerprint(save.name.normalize('NFC')))
      if (save?.since !== undefined) args.push(String(save.since))
      const valid =
        save && save.since === undefined ? /^[1-9]\d*$/ : /^[\da-f]{64}:[\da-f]{64}(?::desktop)?$/

      execFile(
        executor,
        args,
        { encoding: 'utf8', timeout: 500, maxBuffer: 256, signal },
        (error, out) => resolve(!error && valid.test(out.trim()) ? out.trim() : null),
      )
    })
}

export async function finishSave(
  name: string,
  sheet: StepWindow,
  send: () => Promise<Result>,
  front: () => CaptureAdmission,
  written: ReturnType<typeof fileMark> | undefined,
  signal: AbortSignal,
): Promise<Result> {
  const before = front()

  if (
    !written ||
    before.kind !== 'allowed' ||
    !sameSurface(before.surface, sheet) ||
    before.surface.bundleId !== 'com.apple.TextEdit'
  )
    return { sent: false, outcome: refused('target_changed') }
  const document = await written(sheet, signal, { name })

  if (!document || signal.aborted) return { sent: false, outcome: refused('target_changed') }
  const since = Date.now()
  const result = await send()

  if (!result.sent || (!result.outcome.ok && result.outcome.reason !== 'unconfirmed')) return result
  const closing = performance.now() + STEP_WATCH_MS
  let opened = false
  const proof = await watchFor<string | false>(
    async () => {
      const now = front()

      if (now.kind !== 'allowed') return false
      if (!opened && sameSurface(now.surface, sheet) && performance.now() < closing) return null
      if (
        now.surface.appPid !== sheet.appPid ||
        now.surface.bundleId !== sheet.bundleId ||
        now.surface.windowId !== Number(document)
      )
        return false
      opened = true

      return written(now.surface, signal, { name, since })
    },
    signal,
    { watchMs: 25_000, pollMs: 500 },
  )

  return {
    sent: true,
    outcome: proof ? toolDone : refused('unconfirmed'),
    ...(proof && proof.endsWith(':desktop') && { savedOnDesktop: true }),
  }
}

/** Whether the save key brought up the panel that asks for a name, so nothing was saved yet. */
export const nameAsked = (
  read: () => Promise<AxSnapshot | null>,
  { appPid }: StepWindow,
  signal: AbortSignal,
) =>
  watchFor(async () => {
    const state = await read().catch(() => null)

    return state?.pid === appPid && asksForName(state) ? true : null
  }, signal)
