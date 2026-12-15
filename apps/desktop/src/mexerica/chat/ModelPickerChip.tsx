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
  hero,
  saving,
  provider,
  runtimeId,
  ...display
}: ComponentProps<typeof ModelChipLabel> & {
  chipRef: RefObject<HTMLButtonElement | null>
  label: string
  hasModel: boolean
  searchable: boolean
  open: boolean
  hero: boolean
  saving: boolean
  provider?: AgentProvider
  runtimeId?: string
}) {
  const Trigger = searchable ? Popover.Trigger : MenuTrigger

  return (
    <Tooltip
      content={
        <span className="flex flex-col gap-1">
          <span className="font-medium text-main">
            {[display.name, display.level].filter(Boolean).join(' · ')}
          </span>
          <span className="flex items-center gap-2">
            {hasModel ? t('Select model') : t('Select effort')} <Kbd combo={EFFORT_SHORTCUT} />
          </span>
        </span>
      }
      disabled={open}
      triggerClassName="min-w-0 shrink"
    >
      <Trigger
        ref={chipRef}
        data-model-chip=""
        aria-label={label}
        className={clsx(
          hero ? 'h-8' : 'h-7',
          'flex min-w-0 max-w-64 items-center gap-1 px-1 @[340px]:gap-1.5 @[340px]:px-1.5 rounded-md text-[12.5px] font-medium text-main transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
        )}
      >
        {saving ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" />
        ) : (
          provider && (
            <AgentProviderIcon
              provider={provider}
              runtimeId={runtimeId}
              className="size-3.5 shrink-0"
            />
          )
        )}
        <ModelChipLabel {...display} />
        <ChevronUp
          size={12}
          strokeWidth={1.8}
          className="hidden shrink-0 text-secondary @[320px]:block"
        />
      </Trigger>
    </Tooltip>
  )
}
