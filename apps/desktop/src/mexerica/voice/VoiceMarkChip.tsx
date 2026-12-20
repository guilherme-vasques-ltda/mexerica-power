import { voiceMarkLabel, voiceMarkOf } from './voice-mark'

/** Says, beside its sender, that a message came from a live call; nothing for any other message. */
export function VoiceMarkChip({ metadata }: { metadata: unknown }) {
  const mark = voiceMarkOf(metadata).voice

  if (!mark) return null

  return (
    <span className="shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-tertiary">
      {voiceMarkLabel(mark)}
    </span>
  )
}
