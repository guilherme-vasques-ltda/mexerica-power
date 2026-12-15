import { Lightbulb, Play } from 'lucide-react'

import { SummaryRow, SummarySection } from '../../components/agent/summary/ChatSummaryRows'
import { locale, t } from '../../i18n'
import { fillText } from '../../i18n/languages'
import { SwitchRow } from '../whatsapp/WhatsappTranscription'

import { previewCopy } from './preview-copy'

export type PreviewOffer = Readonly<{ mode: 'simulation'; seconds: number; tokens: number }>

export type PreviewStatus =
  { kind: 'repeated' | 'risk'; cost: number } | { kind: 'noPrice' | 'unsafe'; cost?: never }

export function AdvisorSetting({
  offer,
  enabled,
  onChange,
}: {
  offer?: PreviewOffer
  enabled: boolean
  onChange: (enabled: boolean) => void
}) {
  if (offer?.mode !== 'simulation') return null
  const copy = previewCopy(locale, offer.seconds, offer.tokens)

  return (
    <SummarySection
      title={copy.guidance}
      header={<p className="mt-1 text-xs leading-relaxed text-secondary">{copy.explanation}</p>}
    >
      <SwitchRow
        label={copy.optIn}
        hint={copy.limit}
        checked={enabled}
        disabled={false}
        onChange={onChange}
      />
    </SummarySection>
  )
}

export function AdvisorUsage({
  offer,
  execution,
  guidance,
}: {
  offer?: PreviewOffer
  execution: number
  guidance: number
}) {
  if (offer?.mode !== 'simulation') return null
  const copy = previewCopy(locale, offer.seconds, offer.tokens)

  return (
    <SummarySection
      title={t('Usage')}
      header={<p className="mt-1 text-xs leading-relaxed text-secondary">{copy.explanation}</p>}
    >
      <SummaryRow
        icon={<Play size={14} aria-hidden />}
        label={copy.execution}
        note={fillText(copy.cost, { amount: execution })}
      />
      <SummaryRow
        icon={<Lightbulb size={14} aria-hidden />}
        label={copy.guidance}
        note={fillText(copy.cost, { amount: guidance })}
      />
    </SummarySection>
  )
}

export function AdvisorChatNotice({
  offer,
  status,
}: {
  offer?: PreviewOffer
  status?: PreviewStatus
}) {
  if (offer?.mode !== 'simulation') return null
  const copy = previewCopy(locale, offer.seconds, offer.tokens)

  return (
    <div role="status">
      {status && (
        <div className="flex items-start gap-2 rounded-lg border border-line-control px-3 py-2">
          <Lightbulb size={15} aria-hidden className="mt-0.5 shrink-0 text-secondary" />
          <div className="space-y-0.5 text-xs leading-relaxed text-secondary">
            <p className="font-medium text-main">
              {copy.guidance}
              {status.cost !== undefined && ` · ${fillText(copy.cost, { amount: status.cost })}`}
            </p>
            <p>{copy[status.kind]}</p>
            <p>{copy.explanation}</p>
          </div>
        </div>
      )}
    </div>
  )
}
