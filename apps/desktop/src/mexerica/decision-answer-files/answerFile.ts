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
  submitted?: true
}

export const ANSWER_FILE_LIMIT = 20

export const expires = (file: AnswerFile) => Date.parse(file.reference?.expiresAt ?? '')
export const ready = (file: AnswerFile, now: number) =>
  file.state === 'ready' && expires(file) > now

export function chooseAnswerFilePaths(
  files: readonly AnswerFile[],
  index: number,
  paths: string[],
) {
  const available = Math.max(0, ANSWER_FILE_LIMIT - files.length)
  const unique = [...new Set(paths)].filter(
    (path) => !files.some((file) => file.index === index && file.path === path),
  )

  return { paths: unique.slice(0, available), overflow: unique.length > available }
}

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
