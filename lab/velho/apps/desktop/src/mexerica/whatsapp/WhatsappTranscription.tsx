import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'

import { ReadFailed } from './ReadFailed'
import { contactsText, waText } from './texts'
import { useBotTranscription, useWhatsappChange } from './use-whatsapp'

import type { TranscriptionChange } from './client'
import type { TranscriptionCapabilities, TranscriptionMedia } from './contract'

const MEDIA = {
  audio: { label: () => waText.transcribeAudio(), hint: () => waText.transcribeAudioHint() },
  video: { label: () => waText.transcribeVideo(), hint: () => waText.transcribeVideoHint() },
} satisfies Record<TranscriptionMedia, { label: () => string; hint: () => string }>

/** A labelled switch with an optional hint, as the bot's settings draw them. */
export function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  disabled: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="space-y-0.5">
        <p className="text-[13px] text-main">{label}</p>
        {hint && <p className="text-xs text-secondary">{hint}</p>}
      </div>
      <Switch checked={checked} disabled={disabled} label={label} onChange={onChange} />
    </div>
  )
}

/**
 * The bot's media transcription. Shown only where the server announces it; a 404 on the bot's
 * route (transcription turned off since) hides it too. Without a key the switches stay off.
 */
export function WhatsappTranscription({
  teamId,
  bot,
  offer,
}: {
  teamId: string
  bot: string
  offer: TranscriptionCapabilities
}) {
  const read = useBotTranscription(teamId, bot, true)
  const transcription = read.data
  const change = useWhatsappChange(teamId, bot)

  if (read.isError)
    return <ReadFailed text={waText.transcriptionFailed()} onRetry={() => void read.refetch()} />
  if (!transcription) return null
  const locked = !transcription.ready || change.isPending
  const save = (body: TranscriptionChange) =>
    change.mutate({ kind: 'setTranscription', change: body })

  return (
    <div className="space-y-3 border-t border-line-control pt-3">
      <p className="text-[13px] font-medium text-main">{waText.transcription()}</p>
      {!transcription.ready && (
        <p className="text-xs text-secondary">{waText.transcriptionNotReady()}</p>
      )}
      {offer.media.map((media) => (
        <SwitchRow
          key={media}
          label={MEDIA[media].label()}
          hint={MEDIA[media].hint()}
          checked={transcription[media]}
          disabled={locked}
          onChange={(on) => save({ [media]: on })}
        />
      ))}
      {offer.contacts.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-main">{waText.transcribeContacts()}</p>
          <AppSelect
            ariaLabel={waText.transcribeContacts()}
            value={transcription.contacts}
            disabled={locked}
            onValueChange={(value) => save({ contacts: offer.contacts.find((c) => c === value) })}
            options={offer.contacts.map((value) => ({ value, label: contactsText[value]() }))}
            size="sm"
          />
        </div>
      )}
      {transcription.pending && (
        <p className="text-xs text-secondary">{waText.transcriptionPending()}</p>
      )}
      <p className="text-xs text-secondary">{waText.transcriptionNotice()}</p>
    </div>
  )
}
