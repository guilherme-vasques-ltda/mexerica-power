// Electron-main file transfer. All S3 traffic happens here in the
// Node main process — never the renderer — so there is no CORS surface and we
// can read local file bytes / write downloads to disk. The backend only ever
// hands us short-lived presigned URLs; bytes flow main-process ⇄ S3 directly.

import * as downloads from './fileTransfer/download'
import { uploadFiles as upload } from './fileTransfer/upload'
import { trackRestartOperation } from './mexerica/restart-activity'

export { readOne, resolveDownloads } from './fileTransfer/download'
export { readText } from './fileTransfer/read-text'
export const downloadAllAsZip = trackRestartOperation(downloads.downloadAllAsZip)
export const downloadOne = trackRestartOperation(downloads.downloadOne)
export const downloadTo = trackRestartOperation(downloads.downloadTo)
export const uploadFiles = trackRestartOperation(upload)
