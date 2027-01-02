export const ICON_SIDE = 64

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read_failed'))
    reader.onerror = () => reject(reader.error ?? new Error('read_failed'))
    reader.readAsDataURL(file)
  })
}

/**
 * Draws a PNG, JPG or SVG into a 64x64 PNG, kept in proportion and centred. An SVG shown as an
 * image runs no script, and only the drawn pixels leave this function.
 */
export async function rasterizeIcon(src: string): Promise<string> {
  const image = new Image()

  image.src = src
  await image.decode()
  const width = image.naturalWidth || ICON_SIDE
  const height = image.naturalHeight || ICON_SIDE
  const scale = Math.min(ICON_SIDE / width, ICON_SIDE / height)
  const canvas = document.createElement('canvas')

  canvas.width = ICON_SIDE
  canvas.height = ICON_SIDE
  const context = canvas.getContext('2d')

  if (!context) throw new Error('canvas_unavailable')
  context.drawImage(
    image,
    (ICON_SIDE - width * scale) / 2,
    (ICON_SIDE - height * scale) / 2,
    width * scale,
    height * scale,
  )

  return canvas.toDataURL('image/png')
}
