// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { copyTransferImage } from '../agent/panel/copyTransferImage'

/** Copying the image under the pointer, when the right-click landed on a chat image. */
export function copyImageAction(target: EventTarget, teamId: string, channelId: string) {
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
