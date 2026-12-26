import {
  Archive,
  Copy,
  Download,
  Ellipsis,
  FolderInput,
  FolderOpen,
  Link2,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react'

import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { useWorkspaceRowLink } from '../../lib/workspaceRowLink'

import { itemName } from './items'
import { PublicLinks } from './PublicLinks'

import type { DriveItem } from './items'

type Props = {
  teamId: string
  userId: string
  item: DriveItem
  /** The person may open the item to anyone. */
  canPublicLink?: boolean
  filter?: string
  onOpen?: () => void
  onDownload?: () => void
  onRename?: () => void
  onMove?: () => void
  onDuplicate?: () => void
  onShare?: () => void
  onRemove?: () => void
}

/** The actions of one row. Each is there only when the person may do it. */
export function ItemMenu({
  teamId,
  userId,
  item,
  canPublicLink,
  filter,
  onOpen,
  onDownload,
  onRename,
  onMove,
  onDuplicate,
  onShare,
  onRemove,
}: Props) {
  const [sharing, setSharing] = useState(false)
  const { linkForRow, copyLink } = useWorkspaceRowLink()
  const href = filter ? linkForRow({ active: 'team.drive', filter }) : ''
  const document = item.type === 'document'
  const privateLink = !document && (item.target.scope === 'personal' || item.target.scope === 'bot')
  const share = onShare ?? (href ? () => setSharing(true) : undefined)

  if (!onRename && !onMove && !onDuplicate && !share && !onRemove && !onDownload) return null

  return (
    <>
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
          {onDuplicate && (
            <MenuItem icon={<Copy className="size-3.5" />} onClick={onDuplicate}>
              {t('Duplicate')}
            </MenuItem>
          )}
          {share && (
            <MenuItem icon={<Users className="size-3.5" />} onClick={share}>
              {t('Share')}
            </MenuItem>
          )}
          {href && (
            <MenuItem icon={<Link2 className="size-3.5" />} onClick={() => void copyLink(href)}>
              {t('Copy link')}
            </MenuItem>
          )}
          {onRemove && (
            <MenuItem
              destructive
              icon={document ? <Archive className="size-3.5" /> : <Trash2 className="size-3.5" />}
              onClick={onRemove}
            >
              {document
                ? t('Archive')
                : item.type === 'file'
                  ? t('Move to the trash')
                  : t('Delete')}
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
      {sharing && href && (
        <Modal open title={t('Share')} width={420} onClose={() => setSharing(false)}>
          <div className="space-y-3 p-4 text-[13px]">
            <p className="truncate font-semibold">{itemName(item)}</p>
            <p className="text-secondary">
              {privateLink
                ? t('Only you can open this link.')
                : t('Only people who already have access can open this link.')}
            </p>
            <Button size="sm" onClick={() => void copyLink(href)}>
              <Link2 className="size-4" />
              {t('Copy link')}
            </Button>
            {canPublicLink && <PublicLinks teamId={teamId} userId={userId} item={item} />}
          </div>
        </Modal>
      )}
    </>
  )
}
