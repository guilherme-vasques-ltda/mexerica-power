// The name a WhatsApp media gets in the bot's `whatsapp/` folder (MEP-180).
import { fileName } from './names'

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'audio/aac': '.aac',
  'audio/amr': '.amr',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/webm': '.webm',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/3gpp': '.3gp',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
}

/**
 * A document keeps its own name when it is a valid file name. Anything else is named "image
 * YYYY-MM-DD HH-MM-SS.jpg": the kind and the message's time, nothing of the contact.
 */
export function mediaName(kind: string, contentType: string, at: Date, name?: string) {
  const own = kind === 'document' ? fileName(name) : null

  if (own) return own
  const stamp = at.toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '-')

  return `${kind} ${stamp}${EXTENSIONS[contentType] ?? ''}`
}
