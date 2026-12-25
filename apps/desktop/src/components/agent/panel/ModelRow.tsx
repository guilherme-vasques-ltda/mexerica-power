import { useId } from 'react'

import { NewModelBadge } from '../../../mexerica/model-catalog/NewModelBadge'
import { Kbd } from '../../ui/kbd'
import { MenuCheckboxItem } from '../../ui/menu'
import { Tooltip } from '../../ui/tooltip'

/**
 * One model in the model menu. Its description shows beside the row on hover,
 * and the row names it as its description, so a screen reader hears it on reaching the row.
 */
export function ModelRow({
  label,
  description,
  hint,
  isNew,
  checked,
  disabled,
  onSelect,
}: {
  label: string
  description?: string | null
  /** A key that picks this row while the menu is open. */
  hint?: string
  isNew?: boolean
  checked: boolean
  disabled?: boolean
  onSelect: () => void
}) {
  const id = useId()
  const row = (
    <MenuCheckboxItem
      checked={checked}
      onCheckedChange={onSelect}
      disabled={disabled}
      describedBy={description ? id : undefined}
    >
      <span className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {isNew && <NewModelBadge />}
        {hint && <Kbd combo={hint} />}
      </span>
      {description && (
        <span id={id} className="sr-only">
          {description}
        </span>
      )}
    </MenuCheckboxItem>
  )

  return description ? (
    <Tooltip content={description} side="right" triggerClassName="grid">
      {row}
    </Tooltip>
  ) : (
    row
  )
}
