import { useState } from 'react'

import { dictationReserveProvider } from '../../../../shared/mexerica/voice/voice-reserve'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { speechToTextName } from '../providers'
import { saveAccountReserve, useAccountReserve } from '../use-voice-reserve'

import { VoiceField } from './BotVoiceFields'
import { reserveNotice, useReserveSubmit } from './reserve-editor-helpers'
import { ReserveNotice } from './ReserveNotice'

import type { ReserveValues } from '../../../../shared/mexerica/voice/voice-reserve'
import type { VoiceCapabilities } from '../contract'
import type { DictationKey } from '../dictation-offer'

export function DictationReserveEditor({
  userId,
  voice,
  primary: raw,
  usable,
}: {
  userId: string
  voice: VoiceCapabilities | null
  primary: string
  usable: DictationKey['provider'][]
}) {
  const offer = voice?.reserve?.dictation
  const state = useAccountReserve(userId, 'dictation', Boolean(offer))
  const [draft, setDraft] = useState<ReserveValues['dictation']['choice']['provider']>()
  const [confirm, setConfirm] = useState(false)
  const operation = useReserveSubmit<'dictation'>((value) =>
    state.data
      ? saveAccountReserve(userId, 'dictation', value, state.data.revision)
      : Promise.resolve(),
  )

  if (!offer || !state.data)
    return state.isError ? (
      <p role="status" className="text-[12px] text-warning">
        {t('Could not load the reserve service')}
      </p>
    ) : null
  const saved = state.data.value
  const primary = dictationReserveProvider(raw)
  const available =
    primary && offer.primary.includes(primary)
      ? offer.secondary.filter((provider) => provider !== primary && usable.includes(provider))
      : []
  const secondary = draft ?? saved?.choice.provider
  const canActivate = primary && secondary && available.includes(secondary)
  const active =
    canActivate &&
    saved?.active &&
    saved.noticeVersion === 1 &&
    saved.primaryProvider === primary &&
    !draft
  const notice =
    primary &&
    secondary &&
    reserveNotice('dictation', speechToTextName(primary), speechToTextName(secondary))

  if (!available.length && !saved) return null

  return (
    <div className="space-y-2">
      <VoiceField
        label={t('Reserve (optional)')}
        value={secondary ?? ''}
        options={[
          { value: '', label: t('No reserve') },
          ...available.map((provider) => ({ value: provider, label: speechToTextName(provider) })),
          ...(secondary && !available.includes(secondary)
            ? [{ value: secondary, label: speechToTextName(secondary), disabled: true }]
            : []),
        ]}
        pick={(value) => {
          setDraft(dictationReserveProvider(value))
          if (!value && saved) operation.submit(null)
        }}
        disabled={operation.busy}
      />
      {notice && <p className="text-[13px] text-secondary">{notice}</p>}
      {active && <p className="text-[12px] text-secondary">{t('Reserve is active')}</p>}
      {canActivate && !active && (
        <Button
          size="sm"
          variant="secondary"
          disabled={operation.busy}
          onClick={() => setConfirm(true)}
        >
          {t('Activate reserve')}
        </Button>
      )}
      <ReserveNotice
        open={Boolean(confirm && canActivate)}
        close={() => setConfirm(false)}
        confirm={() => {
          if (!canActivate) return

          setConfirm(false)
          setDraft(undefined)
          operation.submit({
            primaryProvider: primary,
            choice: { provider: secondary },
            acceptedNoticeVersion: 1,
          })
        }}
        notices={notice ? [{ text: notice }] : []}
      />
    </div>
  )
}
