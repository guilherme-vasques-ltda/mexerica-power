// The fixture's pictures, drawn here so no binary file is kept.
export const id = (letter: string) => letter.repeat(24)

function cover(draw: CanvasRenderingContext2D, x: number, [top, bottom]: string[], title: string) {
  const sky = draw.createLinearGradient(0, 0, 0, 800)

  sky.addColorStop(0, top)
  sky.addColorStop(1, bottom)
  draw.fillStyle = sky
  draw.fillRect(x, 0, 600, 800)
  draw.fillStyle = '#fff6'
  draw.beginPath()
  draw.arc(x + 300, 430, 150, 0, Math.PI * 2)
  draw.fill()
  draw.fillStyle = '#fff'
  draw.font = 'bold 84px sans-serif'
  draw.textAlign = 'center'
  draw.fillText(title, x + 300, 180)
  draw.font = '40px sans-serif'
  draw.fillText('Guia de verão', x + 300, 740)
}

export function picture(fileId: string) {
  const canvas = document.createElement('canvas')
  const board = fileId === id('c')

  canvas.width = board ? 1200 : 600
  canvas.height = 800
  const draw = canvas.getContext('2d')!

  if (board) {
    cover(draw, 0, ['#1d6b4f', '#8fd0a8'], 'Versão A')
    cover(draw, 600, ['#3b2a6b', '#c49bd9'], 'Versão B')
  } else if (fileId === id('b')) cover(draw, 0, ['#0b4a78', '#4fb3c4'], 'Mar aberto')
  else cover(draw, 0, ['#b4331d', '#f6a12b'], 'Pôr do sol')

  return new Promise<Uint8Array>((resolve) => {
    canvas.toBlob((blob) => void blob!.arrayBuffer().then((b) => resolve(new Uint8Array(b))))
  })
}
