import { capyOriginView, whatsappOriginView } from './types'

import type { StorageFile } from './types'

/** What an app sees of a file: never the object key or where the bytes live. */
export function publicFile(file: StorageFile) {
  return {
    id: file._id,
    folder: file.folder,
    name: file.name,
    size: file.size,
    contentType: file.contentType,
    state: file.state === 'uploading' || file.state === 'discarding' ? 'pending' : file.state,
    ...(file.sha256 ? { sha256: file.sha256 } : {}),
    origin: file.origin.kind,
    ...(file.origin.kind === 'whatsapp' ? { whatsapp: whatsappOriginView(file.origin) } : {}),
    ...(file.origin.kind === 'capy' ? { capy: capyOriginView(file.origin) } : {}),
    createdAt: file.createdAt.toISOString(),
    updatedAt: file.updatedAt.toISOString(),
    ...(file.trashedAt ? { trashedAt: file.trashedAt.toISOString() } : {}),
    ...(file.purgeAfter ? { purgeAfter: file.purgeAfter.toISOString() } : {}),
  }
}
