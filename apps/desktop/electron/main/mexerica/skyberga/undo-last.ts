// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { MacSettings, MacSettingResult, MacSettingStep } from './mac-settings.ts'
import type { PutBackInput } from './live-keys.ts'
import type { QuickDone, QuickRunError } from './quick-runner-types.ts'
import type { createUndoText } from './undo-text.ts'

type Told = { ok: boolean; error?: QuickRunError; notice?: QuickDone }

/** "Undo", when it is about Skyberga's own text. Null leaves it to the app in front. */
export async function undoLast(
  undo: Pick<ReturnType<typeof createUndoText>, 'putBack'>,
  send: (input: PutBackInput) => Promise<Told>,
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

const NOT_CHANGED: Record<Exclude<MacSettingResult, 'done' | 'done_for_now'>, QuickRunError> = {
  not_found: 'quick_unsupported',
  failed: 'quick_setting_unsure',
  unconfirmed: 'quick_setting_unsure',
  protected_app: 'quick_setting_denied',
  macos_asks: 'quick_setting_asks',
  live_paused: 'quick_paused',
}

export async function changeSetting(
  settings: Pick<MacSettings, 'change'>,
  step: MacSettingStep,
  signal: AbortSignal | null,
): Promise<Told> {
  const result = await settings.change(step, signal)

  if (result === 'done') return { ok: true }

  return result === 'done_for_now'
    ? { ok: true, notice: 'quick_setting_for_now' }
    : { ok: false, error: NOT_CHANGED[result] }
}

/** "Undo", when the last thing Skyberga did was to change a setting of the Mac. */
export async function undoSetting(
  settings: Pick<MacSettings, 'undo'>,
  text: Pick<ReturnType<typeof createUndoText>, 'last'>,
  signal: AbortSignal | null,
): Promise<Told | null> {
  const undone = await settings.undo(text.last(), signal)

  if (!undone) return null
  if (undone === 'paused') return { ok: false, error: 'quick_paused' }

  return undone === 'done'
    ? { ok: true, notice: 'quick_setting_undone' }
    : { ok: false, error: `quick_setting_${undone}` }
}
