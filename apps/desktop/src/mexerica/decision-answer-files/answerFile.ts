// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fileNameFromPath } from '../../components/agent/panel/textUtils'

import type { AttachmentReference } from '../files/attachment-upload'

export type AnswerFilesPlace = {
  teamId: string
  sessionId: string
  requestId: string
  revision: number
}

export type AnswerFile = {
  index: number
  id: string
  transferId: string
  inline?: boolean
  name: string
  path: string
  progress: number
  state: 'uploading' | 'ready' | 'failed'
  reference?: AttachmentReference
}

export const expires = (file: AnswerFile) => Date.parse(file.reference?.expiresAt ?? '')
export const ready = (file: AnswerFile, now: number) =>
  file.state === 'ready' && expires(file) > now

export function newFile(index: number, path: string, inline?: boolean): AnswerFile {
  return {
    index,
    id: crypto.randomUUID(),
    transferId: crypto.randomUUID(),
    name: fileNameFromPath(path),
    path,
    state: 'uploading',
    progress: 0,
    inline,
  }
}
