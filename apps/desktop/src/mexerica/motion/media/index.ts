import { safeFileName } from '../../../../shared/mexerica/deliverables-zip.ts'

export { recordMotion } from './recordMotion.ts'

const extensions = new Map([
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['audio/mpeg', '.mp3'],
  ['audio/wav', '.wav'],
  ['application/zip', '.zip'],
  ['application/json', '.json'],
  ['text/plain', '.txt'],
])

// Same local download path as meeting recovery and reports. Electron asks for
// the destination. A click starts the download, it cannot confirm a disk write.
export function saveMotion(blob: Blob, filename: string): Promise<void> {
  const extension = extensions.get(blob.type.split(';')[0])

  if (!blob.size || !extension) return Promise.reject(new Error('Invalid motion export'))

  const link = document.createElement('a')

  link.download = safeFileName(filename, extension, 'motion')
  link.href = URL.createObjectURL(blob)
  try {
    link.click()

    return Promise.resolve()
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
  }
}
