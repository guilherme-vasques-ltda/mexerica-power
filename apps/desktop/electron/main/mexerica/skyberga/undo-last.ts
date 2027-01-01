// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PutBackInput, WindowInput } from './live-keys.ts'
import type { QuickDone, QuickRunError } from './quick-runner-types.ts'
import type { createUndoText } from './undo-text.ts'

type Told = { ok: boolean; error?: QuickRunError; notice?: QuickDone }

/** "Undo", when it is about Skyberga's own text. Null leaves it to the app in front. */
export async function undoLast(
  undo: Pick<ReturnType<typeof createUndoText>, 'putBack'>,
  send: (input: WindowInput | PutBackInput) => Promise<Told>,
  signal: AbortSignal,
): Promise<Told | null> {
  const undone = await undo.putBack(signal, async (input) => {
    const { ok, error } = await send(input)

    if (ok) return 'sent'

    return error === 'quick_unsupported' ? 'unknown' : 'refused'
  })

  if (!undone) return null

  return undone === 'done'
    ? { ok: true, notice: 'quick_undone' }
    : { ok: false, error: `quick_undo_${undone}` }
}
