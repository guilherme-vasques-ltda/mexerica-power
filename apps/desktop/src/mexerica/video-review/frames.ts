export type ReviewSource = { key: object | string; label: string; min?: number; max?: number }

export type ReviewPlayback = {
  mark: () => number | undefined
  seek: (time: number) => void
  frame?: () => HTMLCanvasElement | HTMLVideoElement | null
  source?: () => ReviewSource | undefined
}

export type Crop = { left: number; top: number; width: number; height: number }

export const fullFrame: Crop = { left: 0, top: 0, width: 1, height: 1 }

export function copyFrame(source: HTMLCanvasElement | HTMLVideoElement): HTMLCanvasElement {
  const width = 'videoWidth' in source ? source.videoWidth : source.width
  const height = 'videoHeight' in source ? source.videoHeight : source.height
  const scale = Math.min(1, 1600 / Math.max(width, height))
  const canvas = document.createElement('canvas')

  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const drawing = canvas.getContext('2d')

  if (!drawing || !width || !height) throw new Error('No video frame')
  drawing.drawImage(source, 0, 0, canvas.width, canvas.height)

  return canvas
}

export function frameImage(frame: HTMLCanvasElement, crop?: Crop): Promise<Blob> {
  return new Promise((resolve, reject) => {
    let canvas = frame

    if (crop) {
      const x = Math.floor(crop.left * frame.width)
      const y = Math.floor(crop.top * frame.height)
      const width = Math.max(1, Math.round(crop.width * frame.width))
      const height = Math.max(1, Math.round(crop.height * frame.height))

      canvas = document.createElement('canvas')
      canvas.width = Math.min(width, frame.width - x)
      canvas.height = Math.min(height, frame.height - y)
      const drawing = canvas.getContext('2d')

      if (!drawing) throw new Error('No canvas context')
      drawing.drawImage(frame, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Frame could not be encoded'))
    }, 'image/png')
  })
}

export function reviewTime(time: number): string {
  const millis = Math.round(time * 1000)
  const minutes = Math.floor(millis / 60_000)
  const seconds = Math.floor((millis % 60_000) / 1000)

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis % 1000).padStart(3, '0')}`
}
