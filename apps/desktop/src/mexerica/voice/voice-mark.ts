import { t } from '../../i18n/index.ts'

/**
 * What the server says of a message that came from a live call, and of a Full Access switch that
 * is on but not in effect because of one. The app only reads these: it never sends, changes or
 * clears them, and showing them gives no permission. A server that predates them sends none, and
 * nothing is shown; a value this app does not know is ignored.
 */
export type VoiceMark = { provider: string; proven: boolean }

/** The mark as the server writes it: whole, or nothing. */
export function voiceMarkOf(metadata: unknown): { voice?: VoiceMark } {
  const mark = (metadata as { voice?: Partial<VoiceMark> } | null | undefined)?.voice

  return typeof mark?.provider === 'string' && typeof mark.proven === 'boolean'
    ? { voice: { provider: mark.provider, proven: mark.proven } }
    : {}
}

/**
 * The label of a marked message. Work another conversation handed on, or a Task's report, came
 * from a call without the person having said it; anything else they said themselves. Never the
 * provider's name, nor whether the words were placed in time.
 */
export function voiceMarkLabel(mark: VoiceMark): string {
  return mark.provider === 'delegated' ? t('Origin: call') : t('Sent by voice')
}

/**
 * `typing` is only true when the server says that a new request typed here, by whoever is reading,
 * brings Full Access back. Nothing else promises that: not even "nothing is waiting".
 */
export type VoiceSuspension = { waiting: boolean; typing: boolean }

/** Why a switch that is on has no effect, when the reason is a request said in a call. */
export function voiceSuspensionOf(answer: unknown): VoiceSuspension | undefined {
  const suspended = (
    answer as { suspended?: { by?: unknown; waiting?: unknown; resume?: unknown } } | null
  )?.suspended

  return suspended?.by === 'voice'
    ? { waiting: suspended.waiting === true, typing: suspended.resume === 'type' }
    : undefined
}

export function voiceSuspensionText(suspension: VoiceSuspension): string {
  if (!suspension.typing) return t('Full Access is suspended by a voice request.')

  return suspension.waiting
    ? t(
        'Full Access is suspended by a voice request. When the task ends, type a new request to resume.',
      )
    : t('Full Access is suspended by a voice request. Type a new request to resume.')
}

/**
 * The switch as the person set it. While it is suspended the server answers that Full Access is
 * not in effect; shown as off, choosing "off" would change nothing and the stored switch would
 * stay on. So a suspended switch is shown as on, with the notice beside it, and can be turned off.
 */
export function switchShown(answer: { bypass: boolean }): boolean {
  return answer.bypass || voiceSuspensionOf(answer) !== undefined
}

/**
 * A request said in a live call that the server did not run, by the code it names. A code this
 * app does not know, or none, says nothing here and the stopped turn reads as it always did.
 */
export function voiceNotRunText(code: string | undefined): string | undefined {
  return code === 'voice_engine_closed'
    ? t('This voice request was not run. Type the request in the app.')
    : undefined
}
