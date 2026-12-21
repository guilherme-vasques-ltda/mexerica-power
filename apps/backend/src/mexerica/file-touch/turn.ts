import { fileToolMode, fileTouches } from './activity'

import type { FileTouch } from './activity'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

type Call = {
  mode?: FileTouch['mode']
  touches?: FileTouch[]
  terminal?: boolean
  edit?: boolean
  completion?: ReturnType<typeof setTimeout>
}

const MAX_CALLS = 256

export function observeFileTouchTurn(root: string, record: (touch: FileTouch) => void) {
  const calls = new Map<string, Call>()

  function remember(id: string, call: Call) {
    calls.delete(id)
    calls.set(id, call)
    const oldest = calls.keys().next().value

    if (calls.size > MAX_CALLS && oldest !== undefined) {
      clearTimeout(calls.get(oldest)?.completion)
      calls.delete(oldest)
    }
  }

  function complete(id: string, touches: FileTouch[] | undefined) {
    clearTimeout(calls.get(id)?.completion)
    remember(id, { terminal: true })
    for (const touch of touches ?? []) record(touch)
  }

  function observe(update: PreviewAgentUpdate) {
    if (update.kind !== 'tool' || !update.acpCall || update.toolCallId.length > 240) return
    const id = update.toolCallId
    const prior = calls.get(id)

    if (prior?.terminal) return
    if (
      update.mcpToolId ||
      update.acpCall.didNotRun ||
      update.acpCall.nonFileKind ||
      ['failed', 'cancelled', 'canceled'].includes(update.status)
    ) {
      if (prior || fileToolMode(update)) {
        clearTimeout(prior?.completion)
        remember(id, { terminal: true })
      }

      return
    }
    const mode = fileToolMode(update) ?? prior?.mode

    if (!mode) return
    const parsed = fileTouches(root, update, mode)
    const touches = preferFileDetails(parsed, prior?.touches)
    const name = update.acpCall.tool
    const edit = prior?.edit || name === 'Edit' || name === 'MultiEdit'

    if (prior?.completion) {
      if (update.acpCall.filePatch) complete(id, touches)

      return
    }
    if (update.status !== 'completed') {
      remember(id, { mode, touches, edit })

      return
    }
    if (!edit || update.acpCall.filePatch || touches?.some((touch) => touch.range)) {
      complete(id, touches)

      return
    }
    const completion = setTimeout(() => complete(id, touches), 80)

    completion.unref()
    remember(id, { mode, touches, edit, completion })
  }

  function finish() {
    for (const [id, call] of [...calls]) {
      if (call.completion) complete(id, call.touches)
    }
    calls.clear()
  }

  return Object.assign(observe, { finish })
}

function preferFileDetails(parsed: FileTouch[], previous: FileTouch[] | undefined) {
  if (!parsed.length) return previous
  if (parsed.some((touch) => touch.range)) return parsed
  if (previous?.every((touch) => touch.range && parsed.some(({ path }) => path === touch.path)))
    return previous

  return parsed
}
