// Workspace pay-as-you-go Tool Credits card in Settings -> Billing (MEP-834).
// Works independently of Cloud plans (Light, Power, or no Cloud plan) and hides on self-host without BILLING_URL.
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Coins, KeyRound, Lock } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { CARD, Pill } from '../../views/settings/BillingParts'

import {
  formatToolUsageMetric,
  isInsufficientToolCreditsError,
  toolCreditsQueryKey,
} from './tool-credits-types'

const SERVICE_LABELS: Record<string, () => string> = {
  meetings: () => t('Meetings'),
  'voice-live': () => t('Voice'),
  transcription: () => t('Transcription'),
  translation: () => t('Translation'),
  'mexerica-ai': () => t('Mexerica AI'),
  'web-search': () => t('Web search'),
  image: () => t('Images'),
  jev: () => t('Routing'),
}

function serviceLabel(service: string): string {
  return SERVICE_LABELS[service]?.() ?? service
}

export function ToolCreditsCard({
  teamId,
  isAdmin,
  onOpenByok,
}: {
  teamId: string
  isAdmin: boolean
  onOpenByok?: () => void
}) {
  const [openingCheckout, setOpeningCheckout] = useState(false)
  const { data, refetch } = useQuery({
    queryKey: toolCreditsQueryKey(teamId),
    queryFn: () => api.atlasGetTeamToolCredits(teamId),
    retry: false,
  })

  if (!data?.enabled) return null

  const balanceText =
    data.balanceLabel ??
    (data.balanceCredits !== null
      ? t('{n} credits', { n: data.balanceCredits.toLocaleString() })
      : null)

  async function buyCredits() {
    if (openingCheckout) return
    setOpeningCheckout(true)
    try {
      const { url } = await api.atlasCreateTeamToolCreditsCheckout(teamId)

      await api.appOpenExternal(url)
    } catch (error) {
      toast.apiError(
        isInsufficientToolCreditsError(error)
          ? t('Insufficient tool credits')
          : t('Could not open tool credits checkout'),
        error,
      )
    } finally {
      setOpeningCheckout(false)
    }
  }

  return (
    <section className={CARD} aria-label={t('Tool credits')}>
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold text-main">
          <Coins size={16} className="text-primary" />
          {t('Tool credits')}
        </h2>
        <Pill tone="muted">{t('Pay-as-you-go')}</Pill>
        {data.hasRecallByok && <Pill tone="success">{t('Recall.ai BYOK active')}</Pill>}
      </div>

      <p className="text-[13px] text-secondary">
        {t(
          'Separate from your Cloud plan. Buy credit packs for managed workspace tools (meetings, voice, AI, and search) even without a Cloud plan.',
        )}
      </p>

      {data.balanceUnavailable ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-warning">
          <AlertCircle size={14} />
          <span>{t('Could not load tool credits balance.')}</span>
          <Button type="button" size="sm" variant="secondary" onClick={() => void refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-[12px] font-medium text-tertiary">{t('Current balance')}</span>
          <span className="text-[20px] font-semibold text-main">
            {balanceText ?? t('0 credits')}
          </span>
        </div>
      )}

      <p className="text-[12px] text-tertiary">
        {t(
          'Meeting bots are billed from the moment they join a call, including waiting-room time.',
        )}
      </p>

      {data.usageByTool.length > 0 && (
        <div className="space-y-1.5 border-t border-line-control/50 pt-3">
          <div className="text-[12px] font-medium text-secondary">
            {t('Usage by tool (last 30 days)')}
          </div>
          <ul className="space-y-1 text-[12.5px] text-secondary">
            {data.usageByTool.map((row) => (
              <li key={row.service} className="flex items-center justify-between">
                <span>{serviceLabel(row.service)}</span>
                <span className="font-mono text-main">{formatToolUsageMetric(row)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {isAdmin ? (
          <Button
            type="button"
            size="sm"
            disabled={openingCheckout}
            onClick={() => void buyCredits()}
          >
            {openingCheckout ? t('Opening…') : t('Buy credits')}
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-tertiary">
            <Lock size={13} />
            {t('Only workspace administrators can buy credit packs.')}
          </span>
        )}
        {onOpenByok && (
          <Button type="button" size="sm" variant="secondary" onClick={onOpenByok}>
            <KeyRound size={13} className="mr-1.5" />
            {t('Use my own key (BYOK)')}
          </Button>
        )}
      </div>
    </section>
  )
}
