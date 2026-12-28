import type { DeletionRequest, StoredFile } from './contract'

/** The files a deletion request names that are known here; the rest are counted apart. */
export function filesOfRequest(request: DeletionRequest, known: StoredFile[]) {
  const byId = new Map(known.map((file) => [file.id, file]))
  const found = request.fileIds.flatMap((id) => byId.get(id) ?? [])

  return { found, unknown: request.fileIds.length - found.length }
}
