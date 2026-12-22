import {
  Archive,
  Download,
  Ellipsis,
  FolderInput,
  FolderOpen,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { itemName } from './items'

import type { DriveItem } from './items'

type Props = {
  item: DriveItem
  onOpen?: () => void
  onDownload?: () => void
  onRename?: () => void
  onMove?: () => void
  onShare?: () => void
  onRemove?: () => void
}

/** The actions of one row. Each is there only when the person may do it. */
export function ItemMenu({ item, onOpen, onDownload, onRename, onMove, onShare, onRemove }: Props) {
  if (!onRename && !onMove && !onShare && !onRemove) return null
  const document = item.type === 'document'

  return (
    <Menu>
      <MenuTrigger
        aria-label={t('Actions for {name}', { name: itemName(item) })}
        className="shrink-0 rounded-md p-1.5 text-secondary hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        <Ellipsis className="size-4" />
      </MenuTrigger>
      <MenuContent align="end">
        {onOpen && (
          <MenuItem icon={<FolderOpen className="size-3.5" />} onClick={onOpen}>
            {t('Open')}
          </MenuItem>
        )}
        {onDownload && (
          <MenuItem icon={<Download className="size-3.5" />} onClick={onDownload}>
            {document ? t('Export Markdown (.md)') : t('Download')}
          </MenuItem>
        )}
        {onRename && (
          <MenuItem icon={<Pencil className="size-3.5" />} onClick={onRename}>
            {t('Rename')}
          </MenuItem>
        )}
        {onMove && (
          <MenuItem icon={<FolderInput className="size-3.5" />} onClick={onMove}>
            {t('Move')}
          </MenuItem>
        )}
        {onShare && (
          <MenuItem icon={<Users className="size-3.5" />} onClick={onShare}>
            {t('Share')}
          </MenuItem>
        )}
        {onRemove && (
          <MenuItem
            destructive
            icon={document ? <Archive className="size-3.5" /> : <Trash2 className="size-3.5" />}
            onClick={onRemove}
          >
            {document ? t('Archive') : item.type === 'file' ? t('Move to the trash') : t('Delete')}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  )
}
