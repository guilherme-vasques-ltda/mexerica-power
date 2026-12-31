import { Copy, Plus, Trash2, Type } from 'lucide-react'

import { MenuItem, MenuSeparator } from '../../components/ui/menu'
import { t } from '../../i18n'

import type { ToolbarProps } from '../../design/canvas/Toolbar'

type Props = Pick<
  ToolbarProps,
  | 'pages'
  | 'pageId'
  | 'onAddPage'
  | 'onMovePage'
  | 'onRenamePage'
  | 'onDuplicatePage'
  | 'onDeletePage'
>

/** The part of the page menu that changes pages, which a Viewer does not get. */
export function PageEditItems({
  pages,
  pageId,
  onAddPage,
  onMovePage,
  onRenamePage,
  onDuplicatePage,
  onDeletePage,
}: Props) {
  return (
    <>
      <MenuSeparator />
      <MenuItem icon={<Plus className="size-3.5" />} onClick={onAddPage}>
        {t('New page')}
      </MenuItem>
      <MenuItem disabled={pages.at(0)?.id === pageId} onClick={() => onMovePage(-1)}>
        {t('Move up')}
      </MenuItem>
      <MenuItem disabled={pages.at(-1)?.id === pageId} onClick={() => onMovePage(1)}>
        {t('Move down')}
      </MenuItem>
      <MenuItem icon={<Type className="size-3.5" />} onClick={() => onRenamePage(pageId)}>
        {t('Rename page')}
      </MenuItem>
      <MenuItem icon={<Copy className="size-3.5" />} onClick={() => onDuplicatePage(pageId)}>
        {t('Duplicate page')}
      </MenuItem>
      <MenuItem
        icon={<Trash2 className="size-3.5" />}
        destructive
        disabled={pages.length <= 1}
        onClick={() => onDeletePage(pageId)}
      >
        {t('Delete page')}
      </MenuItem>
    </>
  )
}
