export const COPY_TRANSFER_ARG = '--mexerica-copy-transfer'
export const COPY_TRANSFER_CHANNEL = 'fileTransfer:copyOne'
export const COPY_TRANSFER_MAX_BYTES = 25 * 1024 * 1024

export type CopyTransferSource = {
  teamId: string
  channelId?: string
  groupId: string
  fileId: string
}

export type CopyTransferResult =
  | 'copied'
  | 'superseded'
  | 'clipboard-changed'
  | 'clipboard-unreadable'
  | 'unavailable'
  | 'too-large'
  | 'failed'
