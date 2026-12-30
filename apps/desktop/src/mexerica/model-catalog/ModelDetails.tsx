import { Popover } from '@base-ui/react/popover'
import { Info } from 'lucide-react'

import { splitProvider } from '../../components/agent/panel/modelSelectorParts'
import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'
import { modelChoiceLabel } from '../../lib/configLabels'

import { publicModelDetails } from './match'

import type { CatalogIndex, ModelChoice } from './match'
import type { ReactNode } from 'react'

const tokens = new Intl.NumberFormat(locale)
const rate = new Intl.NumberFormat(locale, { maximumSignificantDigits: 12 })

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-secondary">{label}</dt>
      <dd className="text-end font-medium tabular-nums text-main">{children}</dd>
    </div>
  )
}

export function ModelDetails({
  choice,
  catalog,
  inRow = false,
}: {
  choice: ModelChoice
  catalog: CatalogIndex | null
  inRow?: boolean
}) {
  const name = splitProvider(modelChoiceLabel(choice))[1]
  const details = publicModelDetails(catalog, choice)
  const price = details?.variablePrice ? undefined : details?.price
  const label = t('Model details for {name}', { name })
  const unknown = t('Not reported')

  return (
    <Popover.Root>
      <Popover.Trigger
        render={
          <IconButton
            size={inRow ? 'md' : 'sm'}
            label={label}
            icon={<Info aria-hidden />}
            className="text-link"
            tabIndex={inRow ? -1 : undefined}
          />
        }
      />
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={6} collisionPadding={12} className="z-floating">
          <Popover.Popup className="titlebar-no-drag w-72 max-w-[var(--available-width)] space-y-3 rounded-lg border border-line-control bg-surface-raised p-3 text-[13px] shadow-[shadow:var(--surface-shadow)] outline-none">
            <Popover.Title className="break-words font-semibold text-main" dir="auto">
              {name}
            </Popover.Title>
            <dl className="space-y-1">
              <Fact label={t('Context window')}>
                {details?.contextWindow
                  ? t('{count} tokens', { count: tokens.format(details.contextWindow) })
                  : unknown}
              </Fact>
              <Fact label={t('Image input')}>
                {details?.imageInput === undefined
                  ? unknown
                  : details.imageInput
                    ? t('Yes')
                    : t('No')}
              </Fact>
            </dl>
            <div className="space-y-1">
              <h3 className="font-semibold text-main">{t('Published price')}</h3>
              {price ? (
                <>
                  <p className="text-xs text-secondary">{t('USD per million tokens')}</p>
                  <dl className="space-y-1">
                    <Fact label={t('Input')}>
                      <bdi>{rate.format(price.input)}</bdi>
                    </Fact>
                    <Fact label={t('Output')}>
                      <bdi>{rate.format(price.output)}</bdi>
                    </Fact>
                    {price.cacheRead !== undefined && (
                      <Fact label={t('Cache read')}>
                        <bdi>{rate.format(price.cacheRead)}</bdi>
                      </Fact>
                    )}
                    {price.cacheWrite !== undefined && (
                      <Fact label={t('Cache write')}>
                        <bdi>{rate.format(price.cacheWrite)}</bdi>
                      </Fact>
                    )}
                  </dl>
                  <Popover.Description className="pt-1 text-xs text-secondary">
                    {t('Published rates can differ from what your connection charges.')}
                  </Popover.Description>
                </>
              ) : (
                <p className="text-secondary">
                  {details?.variablePrice ? t('Variable price') : unknown}
                </p>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
