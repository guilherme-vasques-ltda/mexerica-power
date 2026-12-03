// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { ChevronDown, Loader2 } from 'lucide-react'

import { ModelChipLabel } from '../../components/agent/panel/ModelChipLabel'
import { EFFORT_SHORTCUT } from '../../components/agent/panel/modelSelectorParts'
import { Kbd } from '../../components/ui/kbd'
import { MenuTrigger } from '../../components/ui/menu'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import type { ComponentProps, RefObject } from 'react'

export function ModelPickerChip({
  chipRef,
  label,
  hasModel,
  searchable,
  open,
  hero,
  saving,
  ...display
}: ComponentProps<typeof ModelChipLabel> & {
  chipRef: RefObject<HTMLButtonElement | null>
  label: string
  hasModel: boolean
  searchable: boolean
  open: boolean
  hero: boolean
  saving: boolean
}) {
  const Trigger = searchable ? Popover.Trigger : MenuTrigger

  return (
    <Tooltip
      content={
        <span className="flex items-center gap-2">
          {hasModel ? t('Select model') : t('Select effort')} <Kbd combo={EFFORT_SHORTCUT} />
        </span>
      }
      disabled={open}
      triggerClassName="min-w-0"
    >
      <Trigger
        ref={chipRef}
        data-model-chip=""
        aria-label={label}
        className={clsx(
          hero ? 'h-8' : 'h-7',
          'flex min-w-0 max-w-64 items-center gap-1 rounded-full px-2 text-[13px] text-main outline-none transition-colors hover:bg-state-hover focus-visible:bg-state-hover',
        )}
      >
        {saving && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
        <ModelChipLabel {...display} />
        <ChevronDown
          size={14}
          strokeWidth={1.8}
          className="hidden shrink-0 text-tertiary @[320px]:block"
        />
      </Trigger>
    </Tooltip>
  )
}
