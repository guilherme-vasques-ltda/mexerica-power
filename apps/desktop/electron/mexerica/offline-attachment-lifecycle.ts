import { createHash } from 'node:crypto'

import { offlineAttachmentMetadata } from './offline-attachment.ts'

import type { OfflineAttachment } from '../../src/mexerica/files/offline-outbox.ts'

type Scope = { hub: string; account: string; team: string; conversation: string; uploadId: string }

export function stageAttachmentReference(
  scope: Scope,
  attachment: OfflineAttachment,
  seal: ((plain: string) => Buffer) | null,
  write: (id: string, bytes: Buffer) => void,
) {
  if (!seal || scope.uploadId !== attachment.uploadId) return false
  const key = createHash('sha256')
    .update(
      JSON.stringify([scope.hub, scope.account, scope.team, scope.conversation, scope.uploadId]),
    )
    .digest('hex')

  write(key, seal(JSON.stringify({ key, attachment: offlineAttachmentMetadata(attachment) })))

  return true
}

export function shouldEraseAttachmentReference(
  candidate: Scope,
  scope: Scope,
  reason: 'complete' | 'cancel' | 'sign_out' | 'switch_team',
) {
  if (candidate.hub !== scope.hub || candidate.account !== scope.account) return false
  if (reason === 'sign_out') return true
  if (candidate.team !== scope.team) return false
  if (reason === 'switch_team') return true

  return candidate.conversation === scope.conversation && candidate.uploadId === scope.uploadId
}
