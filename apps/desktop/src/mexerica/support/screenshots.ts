// The screenshots a person adds to a report card (MEP-991, stage 2). Each one is drawn again into a
// plain JPEG on this computer: the picture alone, without what the file carried beside it, and
// small enough that the report stays within 1 MB. Nothing leaves until the person sends the card.
import { MAX_REPORT_IMAGES, REPORT_MAX_BYTES } from '../../../shared/mexerica/support'

export type Screenshot = { id: string; base64: string; url: string; bytes: number; marked: boolean }

const MAX_SIDE = 1600
const QUALITIES = [0.85, 0.7, 0.55, 0.4]

/** What each screenshot may weigh, so the text and all of them stay within 1 MB. */
export function screenshotBudget(textBytes: number): number {
  return Math.max(0, Math.floor((REPORT_MAX_BYTES - textBytes - 16_000) / MAX_REPORT_IMAGES))
}

const toBase64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''

  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))

  return btoa(binary)
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

/** The file as a JPEG within `budget` bytes, or null when it is not an image or cannot fit. */
export async function prepareScreenshot(
  file: Blob,
  budget: number,
): Promise<Omit<Screenshot, 'id' | 'marked'> | null> {
  const bitmap = await createImageBitmap(file).catch(() => null)

  if (!bitmap) return null
  let scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))

  try {
    for (let round = 0; round < 3; round += 1) {
      const canvas = document.createElement('canvas')

      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const context = canvas.getContext('2d')

      if (!context) return null
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of QUALITIES) {
        const blob = await encode(canvas, quality)

        if (blob && blob.size <= budget)
          return { base64: await toBase64(blob), url: URL.createObjectURL(blob), bytes: blob.size }
      }
      scale *= 0.6
    }

    return null
  } finally {
    bitmap.close()
  }
}
