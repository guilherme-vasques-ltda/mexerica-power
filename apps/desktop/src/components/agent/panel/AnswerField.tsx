// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { t } from '../../../i18n'
import { AnswerPhotoInput } from '../../../mexerica/decision-answer-files/AnswerPhotoInput'
import { stripPhotoMarkers } from '../../../mexerica/decision-answer-files/photoText'
import { offerSpoken, sameAsked } from '../../../mexerica/question-drafts/dictated'
import { isMac } from '../../../lib/platform'
import { Button } from '../../ui/button'
import { InputGroupInput } from '../../ui/input-group'

import { ComposerVoiceButton } from './ComposerVoiceButton'
import { DictationBar } from './DictationBar'
import { useVoiceDictation } from './useVoiceDictation'
import { dictationInsert, isVoiceShortcut } from './voiceDictation'

import type { PhotoField } from '../../../mexerica/decision-answer-files/AnswerPhotoInput'
import type { Asked } from '../../../mexerica/question-drafts/dictated'
import type { KeyboardEvent } from 'react'

/**
 * A question answered in words: a field and "Send", opened by "Other…"; in a form,
 * no button, the card's one Send being its own (`action={null}`). Esc
 * closes it; the caller keeps `text`, so what was typed is there when it opens again.
 * With `voiceTeamId`, a microphone (or mod+shift+U) dictates: while it records, a
 * bar like the iOS composer's takes the field's place. ■ puts the transcript in
 * the field to be read and sent; ↑ sends it as soon as it is in.
 */
export function AnswerField({
  text,
  onText,
  onSend,
  onClose,
  label = t('Your answer'),
  action = t('Send'),
  showEnterHint = false,
  optional = false,
  maxLength,
  voiceTeamId,
  autoFocus = true,
  asked,
  onDictating,
  onCutOff,
  onReview,
  photos,
}: {
  text: string
  /** `earlier` for words dictated before the question last changed. */
  onText: (text: string, earlier?: boolean) => void
  onSend: (text: string) => void
  onClose: () => void
  /** The field's name, shown while it is empty. */
  label?: string
  /** What the button does; null for none, where Return alone sends. */
  action?: string | null
  showEnterHint?: boolean
  /** It may be sent empty. */
  optional?: boolean
  /** The most characters it takes, where the server takes no more. */
  maxLength?: number
  voiceTeamId?: string
  /** It takes the caret as it opens; false for one shown from the start, as a form's "Reply…". */
  autoFocus?: boolean
  /**
   * Which question it answers: words dictated for another one do not enter it, and ↑ pressed
   * before it changed leaves its transcript in the field.
   */
  asked?: Asked
  /** Words started, or stopped, being dictated in it. */
  onDictating?: (on: boolean) => void
  /** It went away with words being dictated for `asked`. */
  onCutOff?: (asked: Asked) => void
  onReview?: () => void
  photos?: PhotoField
}) {
  const field = useRef<HTMLInputElement>(null)
  const editable = useRef<HTMLDivElement>(null)
  const visible = photos ? text : stripPhotoMarkers(text)
  const sendFor = useRef<{ times?: number }>(undefined)
  const voice = useVoiceDictation({
    teamId: voiceTeamId,
    meter: true,
    retry: true,
    about: asked,
    onText: (spoken, { send, about }) => {
      const requested = sendFor.current

      sendFor.current = undefined
      if (!sameAsked(about, asked)) {
        offerSpoken(spoken)

        return
      }
      const next = visible + dictationInsert(spoken, visible)

      onText(next, about && about.times !== asked?.times)
      if (send && requested && requested.times === asked?.times && next.trim()) onSend(next.trim())
    },
  })

  const idle = voice.phase.kind === 'idle'

  // On opening, and when a take ends: the field is back, with any transcript in it.
  const focusNext = useRef(autoFocus)

  useEffect(() => {
    if (!idle) focusNext.current = true
    else if (focusNext.current) (editable.current ?? field.current)?.focus()
  }, [idle])

  const dictating = useStableCallback((on: boolean) => onDictating?.(on))

  useEffect(() => {
    if (idle) return
    dictating(true)

    return () => dictating(false)
  }, [idle, dictating])

  const cutOff = useStableCallback(() => {
    if (!idle && asked) onCutOff?.(asked)
  })

  useEffect(() => () => cutOff(), [cutOff])

  function keyDown(event: KeyboardEvent<HTMLElement>) {
    if (voice.available && isVoiceShortcut(event.nativeEvent, isMac)) {
      event.preventDefault()
      voice.toggle()

      return
    }
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }

  if (!idle)
    return (
      <DictationBar
        phase={voice.phase}
        elapsedMs={voice.elapsedMs}
        levels={voice.levels}
        onCancel={voice.cancel}
        onStop={() => voice.stop()}
        onSend={() => {
          sendFor.current = { times: asked?.times }
          voice.stop({ send: true })
        }}
      />
    )

  return (
    <form
      className="surface-raised composer-surface flex min-w-0 items-center gap-1 rounded-[14px] bg-composer py-2 pl-3 pr-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (optional || visible.trim()) onSend(visible.trim())
      }}
    >
      {photos ? (
        <AnswerPhotoInput
          key={asked?.times}
          field={editable}
          text={visible}
          label={label}
          photos={photos}
          onText={onText}
          onClick={onReview}
          onKeyDown={keyDown}
        />
      ) : (
        <InputGroupInput
          ref={field}
          type="text"
          value={visible}
          maxLength={maxLength}
          onClick={onReview}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={keyDown}
          aria-label={label}
          placeholder={label}
          className="h-7 text-[14.5px] text-main placeholder:text-secondary"
        />
      )}
      {voice.available && <ComposerVoiceButton hero={false} onStart={() => void voice.start()} />}
      {action !== null && (
        <Button
          type="submit"
          size="sm"
          className="h-7 shrink-0 px-2.5 text-[13px]"
          disabled={!optional && !text.trim()}
        >
          {action}
          {showEnterHint && (
            <kbd aria-hidden className="rounded bg-current/15 px-1 text-[11px] font-normal">
              ↵
            </kbd>
          )}
        </Button>
      )}
    </form>
  )
}
