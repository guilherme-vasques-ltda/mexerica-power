// Made-up magenta files for the frame recording.
export function magenta(width: number, height: number) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d')!

  context.fillStyle = '#ff00ff'
  context.fillRect(0, 0, width, height)

  return canvas.toDataURL('image/png')
}

export const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="#ff00ff"/></svg>'

/** One page filled with magenta, written by hand so the offsets are exact. */
export function pdf() {
  const content = '1 0 1 rg 0 0 300 300 re f'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]
  let file = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const at = file.length

    file += `${index + 1} 0 obj\n${object}\nendobj\n`

    return at
  })
  const table = file.length
  const rows = offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')

  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}`
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`

  return new TextEncoder().encode(file)
}

/** A short magenta clip, recorded here so no file has to be kept in the repository. */
export async function clip() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 90 })
  const context = canvas.getContext('2d')!
  const recorder = new MediaRecorder(canvas.captureStream(20), { mimeType: 'video/webm' })
  const chunks: Blob[] = []
  const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve))

  recorder.ondataavailable = (event) => chunks.push(event.data)
  const paint = window.setInterval(() => {
    context.fillStyle = '#ff00ff'
    context.fillRect(0, 0, 160, 90)
  }, 30)

  recorder.start()
  await new Promise((resolve) => window.setTimeout(resolve, 600))
  recorder.stop()
  await stopped
  window.clearInterval(paint)

  return URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))
}
