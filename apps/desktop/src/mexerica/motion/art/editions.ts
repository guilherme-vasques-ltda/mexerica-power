import { paintKinetic } from './kinetic'

import type { Production } from '../production'

const tau = Math.PI * 2
const ink = '#1c1915'
const orange = '#ff5c18'
const warm = '#fff1cf'

function canvasFrame(canvas: HTMLCanvasElement, bg: string) {
  const c = canvas.getContext('2d')

  if (!c) throw new Error('Canvas unavailable')
  c.setTransform(canvas.width / 540, 0, 0, canvas.height / 960, 0, 0)
  c.fillStyle = bg
  c.fillRect(0, 0, 540, 960)
  c.direction = 'ltr'
  c.textBaseline = 'alphabetic'
  c.textAlign = 'left'

  return c
}

// Follow a closed path parametrically. Sampling t=duration and t=0 yields
// the same pose, without an extra copy of the first frame in the export.
function orbit(canvas: HTMLCanvasElement, time: number, plan: Production) {
  const phase = ((time % plan.segundos) / plan.segundos) * tau
  const c = canvasFrame(canvas, ink)
  const copy = plan.cenas[0].texto || plan.cenas[0].objetivo

  c.font = '1000 90px "Nunito Variable",sans-serif'
  c.letterSpacing = '-3px'
  c.textAlign = 'center'
  c.fillStyle = warm
  c.fillText(copy, 270, 132, 450)
  c.save()
  c.translate(270, 467)
  c.scale(0.77, 0.77)
  c.rotate(0.34 * Math.sin(phase) - 0.4)
  // A signal travels through a bundle of closed cables. Each rim lights up
  // at the point touched by the signal.
  for (let i = 0; i < 40; i++) {
    const f = i / 39

    c.save()
    c.rotate(f * 1.62 + 0.29 * Math.sin(phase + f * tau))
    c.beginPath()
    const rx = 138 + f * 37 + 14 * Math.sin(phase + f * tau)
    const ry = 284 - 83 * f
    const x = (f - 0.5) * 120

    c.ellipse(x, 0, rx, ry, 0, 0, tau)
    c.fillStyle = ink
    c.fill()
    c.strokeStyle = i === 39 ? warm : orange
    c.lineWidth = 2.5
    c.stroke()
    c.beginPath()
    const a = phase - f * 1.55

    c.arc(x + rx * Math.cos(a), ry * Math.sin(a), i === 39 ? 15 : 4, 0, tau)
    c.fillStyle = i === 39 ? orange : warm
    c.fill()
    c.restore()
  }
  c.restore()
  c.letterSpacing = '0px'
  for (let i = 0; i < 51; i++) {
    const h = 7 + 38 * ((1 + Math.cos(phase - (tau * i) / 51)) / 2) ** 14

    c.fillStyle = h > 29 ? warm : orange
    c.fillRect(43 + i * 9, 845 - h, 4, h)
  }
}

// Keep labels and values paired on the same beat. The small row at the bottom
// remembers earlier values without implying that different units share a scale.
function steps(canvas: HTMLCanvasElement, time: number, plan: Production, index: number) {
  const all = plan.cenas
  const shot = all[index]
  const c = canvasFrame(canvas, index % 2 ? ink : warm)
  const fg = index % 2 ? warm : ink
  const local = (time - shot.inicio) / (shot.fim - shot.inicio)
  const settle = 1 - (1 - Math.min(1, local * 3.2)) ** 4
  const beat = Math.min(1, (time - shot.inicio) * 2.7)
  const progress = local

  c.textAlign = 'center'
  c.fillStyle = fg
  const pitch = 460 / all.length

  for (let i = 0; i < all.length; i++) {
    const x = 40 + pitch * i

    c.fillStyle = index % 2 ? '#574737' : '#dccbad'
    c.fillRect(x, 94, pitch - 6, 7)
    c.fillStyle = orange
    c.fillRect(x, 94, (pitch - 6) * (i < index ? 1 : i === index ? progress : 0), 7)
  }
  c.save()
  c.translate(270, 352 + 34 * (1 - settle))
  const value = String(shot.valor)

  c.font = '1000 485px "Nunito Variable",sans-serif'
  c.letterSpacing = '-17px'
  const metrics = c.measureText(value)
  const scale = Math.min(1, 450 / metrics.width) * (0.94 + 0.06 * progress)

  c.scale(scale, scale)
  c.fillStyle = fg
  c.fillText(value, -8, (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2)
  c.restore()
  c.fillStyle = fg
  c.letterSpacing = '-3px'
  c.font = '1000 79px "Nunito Variable",sans-serif'
  c.fillText(shot.texto || shot.objetivo, 270, 645 + 28 * (1 - beat), 464)
  c.letterSpacing = '0px'
  c.font = '900 31px "Nunito Variable",sans-serif'
  for (let i = 0; i < all.length; i++) {
    const x = 40 + pitch * (i + 0.5)
    const here = i === index
    const r = here ? 37 + 4 * Math.sin(progress * Math.PI) : 31

    c.fillStyle = here ? orange : fg
    c.beginPath()
    c.arc(x, 767, r, 0, tau)
    if (i <= index) {
      c.fill()
      c.fillStyle = here || index % 2 ? ink : warm
      c.fillText(String(all[i].valor), x, 778, 52)
    } else {
      c.strokeStyle = fg
      c.lineWidth = 3
      c.stroke()
    }
    if (i < all.length - 1 && pitch > 86) {
      c.beginPath()
      c.moveTo(x + 43, 767)
      c.lineTo(x + pitch - 43, 767)
      c.lineWidth = 3
      c.strokeStyle = i < index ? orange : fg
      c.stroke()
    }
  }
}
// Absolute zero and the same scale across shots. The value is never tweened.
function quantities(canvas: HTMLCanvasElement, time: number, plan: Production, index: number) {
  const c = canvasFrame(canvas, warm)
  const all = plan.cenas
  const max = Math.max(1, ...all.map((s) => s.valor ?? 0))
  const shot = all[index]
  const step = Math.min(142, 520 / all.length)

  c.fillStyle = ink
  c.font = '1000 176px "Nunito Variable",sans-serif'
  c.letterSpacing = '-7px'
  c.fillText(String(shot.valor), 37, 219, 454)
  c.letterSpacing = '-1px'
  c.font = '950 44px "Nunito Variable",sans-serif'
  c.fillText(shot.texto || shot.objetivo, 43, 281, 452)
  for (let i = 0; i <= index; i++) {
    const s = all[i]
    const y = 368 + i * step
    const t = Math.max(0, Math.min(1, ((time - s.inicio) / (s.fim - s.inicio)) * 2.6))
    const width = 450 * ((s.valor ?? 0) / max) * (1 - (1 - t) ** 3)

    c.fillStyle = i === index ? orange : ink
    c.fillRect(44, y + 2, width, step * 0.37)
    c.font = '900 24px "Nunito Variable",sans-serif'
    c.fillStyle = ink
    c.fillText(s.texto || s.objetivo, 44, y + step * 0.72, 328)
    c.textAlign = 'right'
    c.fillText(String(s.valor), 494, y + step * 0.72, 105)
    c.textAlign = 'left'
  }
}

export function paintEdition(
  canvas: HTMLCanvasElement,
  t: number,
  p: Production,
  i: number,
  logo?: CanvasImageSource,
) {
  if (p.estilo === 'loop') orbit(canvas, t, p)
  else if (p.estilo === 'dados' && p.cenas.map((s) => s.id).join(' ') === 'pedido pecas aprovacao')
    steps(canvas, t, p, i)
  else if (p.estilo === 'dados') quantities(canvas, t, p, i)
  else paintKinetic(canvas, t, p.cenas[i], i, logo)
}
