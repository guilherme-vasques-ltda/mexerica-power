// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { ChevronUp, Loader2 } from 'lucide-react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { ModelChipLabel } from '../../components/agent/panel/ModelChipLabel'
import { EFFORT_SHORTCUT } from '../../components/agent/panel/modelSelectorParts'
import { Kbd } from '../../components/ui/kbd'
import { MenuTrigger } from '../../components/ui/menu'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import type { AgentProvider } from '../../types/runtime'
import type { ComponentProps, RefObject } from 'react'

export function ModelPickerChip({
  chipRef,
  label,
  hasModel,
  searchable,
  open,
  saving,
  provider,
  runtimeId,
  unavailable = false,
  ...display
}: ComponentProps<typeof ModelChipLabel> & {
  chipRef: RefObject<HTMLButtonElement | null>
  label: string
  hasModel: boolean
  searchable: boolean
  open: boolean
  saving: boolean
  provider?: AgentProvider
  runtimeId?: string
  /** The runtime is offline: the saved model shows, marked, until it returns. */
  unavailable?: boolean
}) {
  const Trigger = searchable ? Popover.Trigger : MenuTrigger

  return (
    <Tooltip
      content={
        <span className="flex flex-col gap-1">
          <span className="font-medium text-main">
            {[display.name, display.level].filter(Boolean).join(' · ')}
          </span>
          {unavailable && (
            <span>{t('This runtime is offline. Model settings return when it reconnects.')}</span>
          )}
          <span className="flex items-center gap-2">
            {hasModel ? t('Select model') : t('Select effort')} <Kbd combo={EFFORT_SHORTCUT} />
          </span>
        </span>
      }
      disabled={open}
      triggerClassName="min-w-0 max-w-[46cqw] shrink"
    >
      <Trigger
        ref={chipRef}
        data-model-chip=""
        aria-label={label}
        className={clsx(
          'flex h-7 min-w-0 max-w-64 items-center gap-1 px-1 @[340px]:gap-1.5 @[340px]:px-1.5 rounded-md text-xs @[380px]:text-[13px] font-medium text-secondary transition-colors motion-reduce:transition-none aria-expanded:bg-state-selected hover:text-main hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
        )}
      >
        {saving ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
        ) : (
          provider && (
            <AgentProviderIcon
              provider={provider}
              runtimeId={runtimeId}
              className="size-3.5 shrink-0"
            />
          )
        )}
        <span className={clsx('flex min-w-0', unavailable && 'opacity-60')}>
          <ModelChipLabel {...display} />
        </span>
        {unavailable && (
          <span
            data-model-unavailable=""
            className="shrink-0 rounded border border-line-control px-1 text-[10.5px] font-normal leading-4 text-secondary"
          >
            {t('Unavailable')}
          </span>
        )}
        <ChevronUp
          size={12}
          strokeWidth={1.8}
          className="hidden shrink-0 text-secondary @[380px]:block"
        />
      </Trigger>
    </Tooltip>
  )
}
