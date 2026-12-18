import { Lightbulb, Play } from 'lucide-react'

import { SummaryRow, SummarySection } from '../../components/agent/summary/ChatSummaryRows'
import { locale, t } from '../../i18n'
import { fillText } from '../../i18n/languages'
import { SwitchRow } from '../whatsapp/WhatsappTranscription'

import { previewCharge, previewCopy } from './preview-copy'

import type { PreviewLimits, PreviewStatus } from './preview-copy'

export type PreviewOffer = Readonly<{ mode: 'simulation' }> & PreviewLimits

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
  const copy = previewCopy(locale, offer)

  return (
    <SummarySection
      title={copy.guidance}
      header={<p className="mt-1 text-xs leading-relaxed text-secondary">{copy.explanation}</p>}
    >
      <SwitchRow
        label={copy.optIn}
        hint={`${copy.limit} ${copy.budget}`}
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
  status,
}: {
  offer?: PreviewOffer
  execution: number
  status?: PreviewStatus
}) {
  if (offer?.mode !== 'simulation') return null
  const copy = previewCopy(locale, offer)
  const charge = previewCharge(copy, status)

  return (
    <SummarySection title={`${t('Usage')} · ${copy.simulation}`}>
      <SummaryRow
        icon={<Play size={14} aria-hidden />}
        label={copy.execution}
        note={fillText(copy.cost, { amount: execution })}
      />
      {charge && (
        <SummaryRow
          icon={<Lightbulb size={14} aria-hidden />}
          label={copy.guidance}
          note={charge}
        />
      )}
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
  const copy = previewCopy(locale, offer)
  const detail =
    status && ('cost' in status || status.kind === 'uncertain')
      ? (previewCharge(copy, status) ?? copy.simulation)
      : copy.simulation

  return (
    <div role="status">
      {status && (
        <div className="flex items-start gap-2 rounded-lg border border-line-control px-3 py-2">
          <Lightbulb size={15} aria-hidden className="mt-0.5 shrink-0 text-secondary" />
          <div className="space-y-0.5 text-xs leading-relaxed text-secondary">
            <p className="font-medium text-main">
              {copy.guidance}
              {` · ${detail}`}
            </p>
            <p>{copy[status.kind]}</p>
          </div>
        </div>
      )}
    </div>
  )
}
