import { Popover } from '@base-ui/react/popover'
import { Info } from 'lucide-react'

import { splitProvider } from '../../components/agent/panel/modelSelectorParts'
import { IconButton } from '../../components/ui/icon-button'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { locale, t } from '../../i18n'
import { modelChoiceLabel } from '../../lib/configLabels'
import { useEngineOffer } from '../engine/useEngineOffer'

import { isClaudeAlias, publicModelDetails } from './match'
import { priceRoute, publicPrice } from './priceRoute'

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

type Handle = Popover.Handle<ModelChoice>

const nameOf = (choice: ModelChoice) => splitProvider(modelChoiceLabel(choice))[1]

type ButtonProps = { choice: ModelChoice; handle: Handle }

const labelOf = (choice: ModelChoice) => t('Model details for {name}', { name: nameOf(choice) })

/** Opens the list's one card on this model. */
export function ModelDetailsButton({ choice, handle }: ButtonProps) {
  return (
    <Popover.Trigger
      handle={handle}
      payload={choice}
      render={
        <IconButton
          size="sm"
          label={labelOf(choice)}
          icon={<Info aria-hidden />}
          className="text-link"
        />
      }
    />
  )
}

/**
 * The same, at the end of a model's row: plain, so a long list opens fast. A listbox holds only
 * options to a screen reader, which has the button beside the search.
 */
export function ModelDetailsRowButton({ choice, handle }: ButtonProps) {
  const label = labelOf(choice)

  return (
    <span aria-hidden className="absolute inset-y-0 end-2 flex items-center">
      <Popover.Trigger
        handle={handle}
        payload={choice}
        tabIndex={-1}
        aria-label={label}
        title={label}
        className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-link outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <Info aria-hidden className="size-4" />
      </Popover.Trigger>
    </span>
  )
}

type Runtime = { runtimeId?: string; provider?: string }

export function ModelDetailsCard({
  handle,
  ...props
}: { handle: Handle; catalog: CatalogIndex } & Runtime) {
  return (
    <Popover.Root handle={handle}>
      {({ payload }) => payload && <Card choice={payload} {...props} />}
    </Popover.Root>
  )
}

function Card({
  choice,
  catalog,
  runtimeId,
  provider,
}: { choice: ModelChoice; catalog: CatalogIndex } & Runtime) {
  const card = useEngineOffer().data?.profiles.find((own) => own.runtimeId === runtimeId)?.card
  const route = priceRoute({ runtimeId, provider }, useLocalRuntimeState(), card)
  const details = publicModelDetails(catalog, choice)
  const name = (isClaudeAlias(choice) && details?.name) || nameOf(choice)
  const { rates: price, variable } = details ? publicPrice(details, choice, route) : {}
  const unknown = t('Not reported')

  return (
    <Popover.Portal>
      {/* A click away only closes the card: it never picks the model under it. */}
      <Popover.Backdrop className="titlebar-no-drag fixed inset-0 z-floating" />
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
                <Popover.Description
                  className="space-y-1 pt-1 text-xs text-secondary"
                  render={<div />}
                >
                  {price.tiered && <p>{t('Long conversations cost more.')}</p>}
                  <p>{t('Published rates can differ from what your connection charges.')}</p>
                </Popover.Description>
              </>
            ) : (
              <p className="text-secondary">{variable ? t('Variable price') : unknown}</p>
            )}
          </div>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  )
}
