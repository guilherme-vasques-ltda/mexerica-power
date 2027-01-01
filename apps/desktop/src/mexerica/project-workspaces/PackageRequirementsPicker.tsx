import { useEffect } from 'react'

import { AppSelect } from '../../components/ui/select.tsx'
import { t } from '../../i18n/index.ts'
import { providerName } from '../bot-packages/contract'
import { packageText } from '../bot-packages/texts'
import { useBotPackage, useInstalledPackages } from '../bot-packages/use-bot-packages'

import type { PackageRequirementsSource } from './contract.ts'

function requirementState(state: 'ready' | 'missing' | 'unknown') {
  if (state === 'ready') return packageText.ready()
  if (state === 'missing') return t('Needs attention')

  return packageText.unread()
}

export function PackageRequirementsPicker({
  teamId,
  source,
  onChange,
  disabled,
}: {
  teamId: string
  source?: PackageRequirementsSource
  onChange: (source?: PackageRequirementsSource) => void
  disabled?: boolean
}) {
  const installed = useInstalledPackages(teamId)
  const botId = source?.botId ?? ''
  const bot = installed.data?.find((item) => item.botId === botId)
  const detail = useBotPackage(teamId, botId, Boolean(botId && bot))

  useEffect(() => {
    if (detail.data && source?.revision === -1 && source.packageId === detail.data.packageId)
      onChange({ ...source, packageId: detail.data.packageId, revision: detail.data.revision })
  }, [detail.data, onChange, source])

  if (!installed.data?.length && !source) return null

  return (
    <div className="flex basis-full flex-wrap items-center gap-2">
      <span>{t('Use an installed Bot as the requirements source')}</span>
      <AppSelect
        size="sm"
        ariaLabel={t('Use an installed Bot as the requirements source')}
        disabled={disabled}
        value={botId}
        options={[
          { value: '', label: t('None') },
          ...(installed.data ?? []).map((item) => ({ value: item.botId, label: item.name })),
        ]}
        onValueChange={(value) => {
          const next = installed.data?.find((item) => item.botId === value)

          onChange(
            next ? { botId: next.botId, packageId: next.packageId, revision: -1 } : undefined,
          )
        }}
      />
      {source && detail.isLoading && <span>{t('Checking…')}</span>}
      {source && !bot && <span role="status">{packageText.unread()}</span>}
      {source &&
        source.revision !== -1 &&
        detail.data &&
        (source.packageId !== detail.data.packageId ||
          source.revision !== detail.data.revision) && (
          <span role="alert">
            {t('Needs attention')} · {t('Choose again')}
          </span>
        )}
      {source && detail.isError && <span role="status">{packageText.unread()}</span>}
      {detail.data?.requirements.map((item) => (
        <span key={item.provider} className="basis-full text-[12px] text-secondary">
          {item.required ? packageText.required() : packageText.recommended()} ·{' '}
          {providerName(item.provider)} · {item.reason} · {requirementState(item.state)}
        </span>
      ))}
    </div>
  )
}
