// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Size } from '../image-annotation/annotationModel.ts'

/** File name for an annotated simulator frame, safe on every filesystem. */
export function simulatorFrameFileName(deviceName: string, date = new Date()): string {
  let safe = deviceName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .split('')
    .map((char) => (/[A-Za-z0-9._-]/.test(char) ? char : '-'))
    .join('')
    .slice(0, 48)

  while (safe.startsWith('-')) safe = safe.slice(1)
  while (safe.endsWith('-')) safe = safe.slice(0, -1)
  if (!safe) safe = 'device'
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')

  return `simulator-${safe}-${hours}${minutes}.png`
}

/** Screenshots from the simulator are PNGs; read the IHDR dimensions to place annotations. */
export function pngNaturalSize(bytes: Uint8Array): Size {
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = view.getUint32(16)
    const height = view.getUint32(20)

    if (width > 0 && height > 0) return { width, height }
  }

  return { width: 1, height: 1 }
}
