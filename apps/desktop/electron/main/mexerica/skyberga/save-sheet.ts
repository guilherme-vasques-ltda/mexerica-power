// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { textFingerprint } from './step-draft.ts'
import { watchFor } from './step-evidence.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'
import type { ToolOutcome } from '../../skyberga/live/live-transport.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import type { CaptureAdmission, WindowAddress } from './safety-gate.ts'

type Save = { name: string; since: number }
type Result = { sent: boolean; outcome: ToolOutcome }

export function fileMark(executor: string) {
  return (target: WindowAddress, signal: AbortSignal, save?: Save) =>
    new Promise<string | null>((resolve) => {
      const args = ['--written', String(target.appPid), String(target.windowId)]

      if (save) args.push(textFingerprint(save.name.normalize('NFC')), String(save.since))
      execFile(
        executor,
        args,
        { encoding: 'utf8', timeout: 500, maxBuffer: 256, signal },
        (error, out) =>
          resolve(!error && /^[\da-f]{64}:[\da-f]{64}$/.test(out.trim()) ? out.trim() : null),
      )
    })
}

export async function finishSave(
  name: string,
  sheet: AxSnapshot | null,
  send: () => Promise<Result>,
  front: () => CaptureAdmission,
  written: ReturnType<typeof fileMark> | undefined,
  signal: AbortSignal,
): Promise<Result> {
  if (
    !sheet ||
    sheet.bundleId !== 'com.apple.TextEdit' ||
    !sheet.nodes.some(({ role }) => role === 'AXSheet') ||
    !sheet.nodes.some(({ automation_id, role }) => role === 'AXTextField' && automation_id === 'saveAsNameTextField')
  )
    return { sent: false, outcome: refused('target_changed') }
  const since = Date.now()
  const result = await send()

  if (!result.sent || (!result.outcome.ok && result.outcome.reason !== 'unconfirmed')) return result
  const proof = written && await watchFor(async () => {
    const now = front()

    if (now.kind !== 'allowed' || now.surface.appPid !== sheet.pid ||
        now.surface.bundleId !== sheet.bundleId || now.surface.windowId === sheet.window_id) return null

    return written(now.surface, signal, { name, since })
  }, signal)

  return { sent: true, outcome: proof ? toolDone : refused('unconfirmed') }
}
