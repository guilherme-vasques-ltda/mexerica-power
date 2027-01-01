import { parseAtlasError } from '../../api/errors'
import { createDocument } from '../drive/client'
import { unanswered } from '../drive/failures'
import { CHOOSE_HOST } from '../drive/place'

import type { DriveInput } from '../drive/contract'

export type SaveOutcome =
  | { kind: 'saved'; id: string }
  | { kind: 'uncertain' }
  | { kind: 'conflict' }
  | { kind: 'host' }
  | { kind: 'failed'; error: unknown }

/** A personal copy, never a public link. No answer is not a failure to retry. */
export async function savePersonalCopy(teamId: string, input: DriveInput): Promise<SaveOutcome> {
  try {
    const doc = await createDocument(teamId, input)

    if (!doc.id) return { kind: 'uncertain' }

    return { kind: 'saved', id: doc.id }
  } catch (error) {
    if (unanswered(error)) return { kind: 'uncertain' }
    const { code } = parseAtlasError(error)

    if (code === 'drive_version_conflict') return { kind: 'conflict' }
    if (code === CHOOSE_HOST) return { kind: 'host' }

    return { kind: 'failed', error }
  }
}
