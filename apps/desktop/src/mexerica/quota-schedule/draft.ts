import { mentionedChipOffsets } from '../../components/agent/panel/draftMentionSpans'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { DraftMentionSpan } from '../../components/agent/panel/draftMentionSpans'
import type { ComposerState } from '../../components/agent/panel/useComposerState'

function confirmPlainScheduleText(text: string, hasExtras: boolean): boolean {
  if (!hasExtras && !text.startsWith('/') && text.length <= 60_000) return true
  toast.error(
    t('Could not schedule the message'),
    t('Text only. Uses the same account when its limit resets.'),
  )

  return false
}

type QuotaDraftSend = {
  state: ComposerState
  draftKey?: string
  pending: { current: boolean }
  schedule?: (text: string) => Promise<boolean>
  guard?: (text: string, send: () => void) => boolean
  clear: (
    key: string | undefined,
    text: string,
    mentions: readonly DraftMentionSpan[],
    files: string[],
    textOnly: true,
  ) => void
}

export async function submitQuotaDraft(input: QuotaDraftSend): Promise<boolean> {
  const { state, draftKey, pending, schedule, guard, clear } = input

  if (pending.current || state.composingRef.current || !schedule) return false
  const text = state.readText().trim()
  const editor = state.ref.current
  const mentions = mentionedChipOffsets(editor)
  const hasExtras = Boolean(
    mentions.length || state.readFilePaths().length || state.hasPendingAttachmentEdit(),
  )

  if (!text || !confirmPlainScheduleText(text, hasExtras)) return false
  if (
    guard?.(text, () => {
      if (state.ref.current === editor && state.readText().trim() === text)
        submitQuotaDraft({ ...input, guard: undefined }).catch(() => {})
    })
  )
    return false
  pending.current = true
  try {
    const accepted = await schedule(text)

    if (accepted) clear(draftKey, text, mentions, [], true)

    return accepted
  } finally {
    pending.current = false
  }
}
