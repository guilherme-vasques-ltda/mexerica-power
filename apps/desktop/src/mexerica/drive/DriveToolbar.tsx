import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  FolderInput,
  LayoutGrid,
  List,
  RefreshCw,
  X,
} from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'
import { DriveFolderPicker } from '../projects/DriveFolderPicker'

import { FolderPath } from './FolderPath'
import { itemCount } from './listing'

import type { Location } from './library'
import type { Order, View } from './listing'
import type { DriveMoves } from './useDriveMoves'

type Props = {
  teamId: string
  userId: string
  moves: DriveMoves
  duplicating: boolean
  location: Location
  count?: number
  hasDates: boolean
  hasFiles: boolean
  view: View
  order: Order
  onView: (view: View) => void
  onOrder: (order: Order) => void
  onLocation: (location: Location) => void
  onRefresh: () => void
}

const orders = [
  ['name', t('Name (A–Z)')],
  ['reverse', t('Name (Z–A)')],
  ['modified', t('Last modified')],
  ['size', t('Size')],
] as const

export function DriveToolbar({
  teamId,
  userId,
  moves,
  duplicating,
  location,
  count,
  hasDates,
  hasFiles,
  view,
  order,
  onLocation,
  onRefresh,
  onView,
  onOrder,
}: Props) {
  const selected = moves.selected.length
  const label = order === 'modified' ? t('Last modified') : order === 'size' ? t('Size') : t('Name')
  const Direction = order === 'name' ? ArrowUp : ArrowDown

  return (
    <div className="mb-3 mt-6 flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <FolderPath
          destination={moves.destination}
          browseOnly
          prominent
          rootLabel={location.category === 'trash' ? t('Trash') : undefined}
          folder={location.folder}
          bot={location.target?.scope === 'bot'}
          onFolder={(folder) => onLocation({ ...location, folder, search: '' })}
        />
        {count !== undefined && !selected && !moves.pending && (
          <span className="text-xs text-tertiary" role="status">
            {itemCount(count)}
          </span>
        )}
      </div>
      <div className="ms-auto flex flex-wrap items-center gap-2">
        {duplicating && (
          <span role="status" className="text-secondary">
            {t('Duplicating…')}
          </span>
        )}
        {moves.pending ? (
          <span role="status" className="text-secondary">
            {t('Moving…')}
          </span>
        ) : selected ? (
          <div className="flex items-center gap-2 rounded-lg bg-state-selected ps-3 pe-1 py-1">
            <span role="status" className="font-semibold">
              {selected === 1 ? t('1 selected') : t('{count} selected', { count: selected })}
            </span>
            <Button size="sm" onClick={() => moves.setPicking(true)}>
              <FolderInput className="size-4" />
              {t('Move')}
            </Button>
            <IconButton label={t('Clear selection')} icon={<X />} onClick={moves.clear} />
            {moves.picking && location.target && (
              <DriveFolderPicker
                teamId={teamId}
                userId={userId}
                target={location.target}
                title={t('Move')}
                confirmLabel={t('Move here')}
                accepts={moves.accepts}
                onChoose={moves.move}
                onClose={() => moves.setPicking(false)}
              />
            )}
          </div>
        ) : (
          <IconButton label={t('Refresh')} icon={<RefreshCw />} onClick={onRefresh} />
        )}
        <Menu>
          <MenuTrigger
            render={<Button variant="ghost" size="sm" />}
            aria-label={t('Sort by {column}', { column: label })}
          >
            <Direction className="size-3.5" />
            {label}
            <ChevronDown className="size-3.5" />
          </MenuTrigger>
          <MenuContent align="end">
            {orders
              .filter(
                ([value]) => (value !== 'size' || hasFiles) && (value !== 'modified' || hasDates),
              )
              .map(([value, text]) => (
                <MenuItem key={value} selected={value === order} onClick={() => onOrder(value)}>
                  {text}
                </MenuItem>
              ))}
          </MenuContent>
        </Menu>
        <div
          className="flex items-center gap-0.5 rounded-[10px] bg-surface-sunken p-0.5"
          role="group"
          aria-label={t('View|mode')}
        >
          {(
            [
              ['grid', t('Grid'), LayoutGrid],
              ['list', t('List'), List],
            ] as const
          ).map(([value, name, Icon]) => (
            <IconButton
              key={value}
              label={name}
              icon={<Icon />}
              className="w-9 aria-pressed:bg-surface-raised aria-pressed:text-link aria-pressed:shadow-[shadow:var(--sheet-shadow)]"
              aria-pressed={view === value}
              onClick={() => onView(value)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
