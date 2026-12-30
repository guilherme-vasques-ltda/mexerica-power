// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Copy, CornerUpLeft, NotebookPen } from 'lucide-react'

import { t } from '../../i18n'
import { copyTransferImage } from '../agent/panel/copyTransferImage'

import type { AgentMessageReply } from '../../api'
import type { TakeHome } from '../../mexerica/notebooks/useTakeHome'
import type { ContextMenuItem } from '../ContextMenu'

const copy = (text: string) => void navigator.clipboard.writeText(text)

/** Copying the image under the pointer, when the right-click landed on a chat image. */
export function copyImageAction(
  target: EventTarget,
  teamId: string,
  channelId: string,
): (() => void) | undefined {
  if (!(target instanceof Element)) return
  const thumbnail = target.closest<HTMLElement>('[data-transfer-file-id]')

  if (!thumbnail) return
  const {
    transferGroupId: groupId,
    transferFileId: fileId,
    transferContentType: contentType,
  } = thumbnail.dataset

  if (!groupId || !fileId) return
  const fileName = thumbnail.querySelector('img')?.alt ?? ''

  return () => void copyTransferImage({ teamId, channelId, groupId, fileId, fileName, contentType })
}

export type PostMenu = {
  selection: string
  text: string
  reply?: AgentMessageReply
  /** Set when the right-click landed on an image in the post. */
  copyImage?: () => void
  /** Mexerica: the viewer's Bots whose private notebook can take this post. */
  takeHome?: TakeHome
  /** Mexerica (MEP-1774): "Mark as unread from here", where the server offers it. */
  marking?: ContextMenuItem[]
}

/**
 * What the one Copy item copies, by what was right-clicked: the image under the pointer, else the
 * text selected in the post, else the whole post. Undefined when there is nothing to copy.
 */
function copyAction({ copyImage, selection, text }: PostMenu): (() => void) | undefined {
  if (copyImage) return copyImage
  if (selection) return () => copy(selection)
  if (text) return () => copy(text)
}

/** One item for a single Bot; with several, a heading and one item per Bot, so the pick is explicit. */
function takeHomeItems(take: TakeHome | undefined): ContextMenuItem[] {
  if (!take?.bots.length) return []
  const label = t('Take to my notebook')

  if (take.bots.length === 1) {
    const [bot] = take.bots

    return [{ key: 'take-home', label, icon: NotebookPen, onSelect: () => take.onTake(bot!) }]
  }

  return [
    { key: 'take-home', header: true, label },
    ...take.bots.map((bot) => ({
      key: `take-home:${bot.sessionId}`,
      label: bot.title,
      icon: NotebookPen,
      onSelect: () => take.onTake(bot),
    })),
  ]
}

/** A single Copy item for what was right-clicked, then Reply; each only where it applies. */
export function postMenuItems(
  menu: PostMenu,
  onReply?: (reply: AgentMessageReply) => void,
): ContextMenuItem[] {
  const onCopy = copyAction(menu)
  const copying: ContextMenuItem[] = onCopy
    ? [{ key: 'copy', label: t('Copy'), icon: Copy, onSelect: onCopy }]
    : []
  const { reply } = menu
  const replying: ContextMenuItem[] = [
    ...(reply && onReply
      ? [{ key: 'reply', label: t('Reply'), icon: CornerUpLeft, onSelect: () => onReply(reply) }]
      : []),
    ...(menu.marking ?? []),
  ]

  const taking = takeHomeItems(menu.takeHome)

  return [
    ...copying,
    ...(copying.length > 0 && replying.length > 0
      ? [{ key: 'sep', separator: true as const }]
      : []),
    ...replying,
    ...(taking.length > 0 && copying.length + replying.length > 0
      ? [{ key: 'sep-take-home', separator: true as const }]
      : []),
    ...taking,
  ]
}
export function selectedIn(post: Element): string {
  const selection = window.getSelection()

  if (!selection || selection.isCollapsed) return ''
  const selected = selection.getRangeAt(0)
  const inPost = document.createRange()

  inPost.selectNodeContents(post)
  if (selected.compareBoundaryPoints(Range.START_TO_START, inPost) > 0)
    inPost.setStart(selected.startContainer, selected.startOffset)
  if (selected.compareBoundaryPoints(Range.END_TO_END, inPost) < 0)
    inPost.setEnd(selected.endContainer, selected.endOffset)

  return inPost.toString().trim() ? selection.toString() : ''
}
