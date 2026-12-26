import { chat, split } from './pulsoChat'
import { black, off, orange, posterBox, ease as e, smooth as m, pulsoFrame } from './pulsoPaint'

import type { PulsoFrame } from './pulsoPaint'

export { pulsoCopy } from './pulsoPaint'

const { sin, cos, PI } = Math
const sand = '#e2d6c1'

function opening(frame: PulsoFrame, video: CanvasImageSource | undefined) {
  const { t, photo, darken, tr, bold, dots, rect, icon, label, text } = frame

  if (video) photo([0, 0, 540, 960], video)
  darken(0.57)
  const zoom = 1 + 0.04 * t

  tr(
    [270, 195],
    zoom,
    () => {
      const y = -60 + 22 * (1 - e(t, -0.04, 0.36))

      bold('21', [-201, y, 147, 114], off)
      bold('40', [-19, y, 166, 114], off)
      for (let i = 0; i < 2; i++) dots(-36, y + 40 + i * 48, 9, orange)
      label(String(Math.floor(t)).padStart(2, '0'), [157, y + 92], [41, orange, 940])
    },
    0,
    0.94,
  )
  rect([47, 280, 445 * e(t, 0, 0.4), 1], '#f9f4e5b8')
  icon([60, 316], 13, 18, orange, t * 0.7)
  label('PULSO', [84, 317], [21, off, 970])
  label(text('hora'), [490, 317], [19, off, 880], ['right', 292, 0.03])
  const k = e(t, 0.6, 0.25)

  tr(
    [42, 691 + 24 * (1 - k)],
    1,
    () => {
      rect([0, 0, 305, 56], black, 4)
      dots(23, 28, 6, orange)
      label('FALTAM 20 MINUTOS', [41, 29], [22, off, 925], ['left', 244, 0.022])
    },
    0,
    k,
  )
}

function change({ t, tr, rect, photo, asset, label, bold, stroke, text }: PulsoFrame) {
  // The number comes from the poster itself. Match the box before drawing any type.
  const zoom = m(t, 2.39, 0.31)
  const w = posterBox.scale + (2.58 - posterBox.scale) * zoom
  const centerX = (posterBox.left + 428 * posterBox.scale) * (1 - zoom) + 270 * zoom
  const centerY = (posterBox.top + 865 * posterBox.scale) * (1 - zoom) + 386 * zoom

  if (zoom < 1) {
    photo([centerX - 428 * w, centerY - 865 * w, 540 * w, 960 * w], asset('antes'))

    return
  }
  rect([0, 0, 540, 960], black)
  const cross = m(t, 2.74, 0.25)
  const swap = m(t, 3.02, 0.33)
  const top = 215 - 81 * swap

  label(text('problema'), [37, top - 35], [28, off, 950], ['left', 456, 0.022])
  tr([36, top], 1 - 0.56 * swap, () => {
    rect([0, 0, 468, 342], swap > 0.5 ? '#373630' : orange, 7)
    bold('02', [48, 37, 372, 267], swap > 0.5 ? sand : black)
    if (cross)
      stroke(
        `M37 315L${String(37 + 397 * cross)} ${String(315 - 285 * cross)}`,
        swap > 0.5 ? orange : off,
        20,
      )
  })
  if (swap) {
    tr(
      [0, 336 + 105 * (1 - swap)],
      1,
      () => {
        rect([0, 0, 540, 439], orange)
        bold('05', [48, 54, 444, 327], black)
      },
      0,
      swap,
    )
    stroke('M307 204h157m-48 -48l48 48 -48 48', off, 10)
    rect([37, 810, 466 * e(t, 3.32, 0.43), 3], orange)
  }
}

function wave({ t, rect, tr, c }: PulsoFrame) {
  // Align the center, angle and vanishing point of the vector tunnel to the stage.
  const p = m(t, 13.55, 0.99)
  const x = 270 + 5 * p,
    y = 475 + 32 * p

  rect([0, 0, 540, 960], black)
  const z = e(t, 13.51, 0.39)

  tr(
    [x, y],
    0.7 + 0.3 * z,
    () => {
      for (let i = 0; i < 38; i++) {
        const u = i / 37

        c.save()
        c.translate((1 - p) * (u - 0.5) * 173, (1 - p) * (u - 0.5) * 205)
        c.rotate((1 - p) * (-1.06 + u * 0.85 + (1 - z) * 0.81) - p * 0.48)
        c.beginPath()
        const rx = (1 - p) * (431 - 295 * u) + p * (418 - 320 * u)
        const ry = (1 - p) * (250 - 139 * u) + p * (192 - 146 * u)

        for (let j = 0; j < 150; j++) {
          const q = (2 * PI * j) / 150
          const radius =
            1 + (1 - p) * (0.147 * sin(3 * q - 2 * u + t * 0.85) + 0.038 * cos(5 * q - u))

          c.lineTo(rx * radius * cos(q), ry * radius * sin(q))
        }
        c.closePath()
        c.fillStyle = black
        c.fill()
        c.lineWidth = (1 - p) * (6.7 - 3.6 * u) + p * 2.3
        c.strokeStyle = i % 2 === 0 ? '#ff5e0a' : '#ff8127'
        c.stroke()
        c.restore()
      }
    },
    0,
    z,
  )
}

function stage(frame: PulsoFrame, video: CanvasImageSource | undefined) {
  const { t, photo, tr, rect, label, dots, asset } = frame
  const push = m(t, 13.42, 0.4)

  if (t < 13.82) {
    const scale = posterBox.scale + push * (2.76 - posterBox.scale)
    const y = (posterBox.top + 480 * posterBox.scale) * (1 - push) + 480 * push

    photo(
      [270 - (270 + 43 * push) * scale, y - (480 + 42 * push) * scale, 540 * scale, 960 * scale],
      asset('depois'),
    )
  }
  if (t > 13.57 && t < 14.56) tr([0, 0], 1, () => wave(frame), 0, m(t, 13.57, 0.24))
  if (t >= 14.2 && video) tr([0, 0], 1, () => photo([0, 0, 540, 960], video), 0, m(t, 14.2, 0.34))

  if (t < 15.5 || t > 18.2) return
  const k = e(t, 15.47, 0.26) * (1 - m(t, 17.92, 0.28))

  tr(
    [38, 134 + 20 * (1 - k)],
    1,
    () => {
      rect([0, -39, 360, 76], black, 7)
      dots(22, 0, 6 + 2 * Math.cos(t * 8), orange)
      label('PULSO', [39, 0], [30, off, 1000], ['left', 107])
      rect([157, -39, 203, 76], orange, 6)
      label('PALCO', [172, 0], [30, black, 955], ['left', 102, 0])
      label('05', [286, 0], [51, black, 1000], ['left', 60])
    },
    0,
    k,
  )
}

function signature({ t, c, rect, tr, logo, label, text }: PulsoFrame) {
  // Close the rings at the stage angle and keep the promise visible for the voice tag.
  const radius = 980 * (1 - m(t, 18.04, 0.41))

  rect([0, 0, 540, 960], black)
  c.save()
  c.translate(270, 439)
  c.rotate(-0.46)
  for (let i = 0; i < 11; i++) {
    const r = radius + 342 + i * 17 - (t - 18.25) * 16

    c.beginPath()
    c.ellipse(0, 0, r * 1.54, r, 0, 0, 2 * PI)
    c.strokeStyle = i % 4 === 0 ? orange : '#923818'
    c.lineWidth = 2.6
    c.stroke()
  }
  c.restore()
  const k = e(t, 18.12, 0.39)

  tr([270, 330 + 23 * (1 - k)], 0.93 + 0.07 * k, () => logo(-193, -56, 386), 0, k)
  tr(
    [270, 472],
    1,
    () => {
      label('Um pedido.', [0, 0], [43, off, 945], ['center', 462])
      label('Cartaz e post corrigidos.', [0, 55], [40, off, 915], ['center', 465])
    },
    0,
    e(t, 18.27, 0.35),
  )
  tr(
    [270, 642],
    1,
    () => label(text('assinatura'), [0, 0], [34, '#ff8840', 880], ['center', 412, 0.01]),
    0,
    e(t, 18.32, 0.31),
  )
}

function scene(frame: PulsoFrame, video: CanvasImageSource | undefined) {
  const { t, photo, tr } = frame

  if (t < 1.8) return opening(frame, video)
  if (t < 4.15) return change(frame)
  if (t < 6.48) return chat(frame)
  if (t < 7) {
    if (video) photo([0, 0, 540, 960], video)

    return
  }
  if (t < 12.84) return split(frame)
  if (t < 18.45) stage(frame, video)
  if (t >= 18.04) tr([0, 0], 1, () => signature(frame), 0, m(t, 18.04, 0.35))
}

/** The 20-second cut uses one absolute clock for playback, frame seeking and recording. */
export function paintPulso(
  canvas: HTMLCanvasElement,
  t: number,
  images: ReadonlyMap<string, CanvasImageSource>,
  video: CanvasImageSource | undefined,
  copy: ReadonlyMap<string, string>,
): void {
  const c = canvas.getContext('2d')

  if (!c) throw new Error('Canvas unavailable')
  const frame = pulsoFrame(c, t, images, copy)
  const { rect, tr } = frame

  c.save()
  try {
    c.setTransform(canvas.width / 540, 0, 0, canvas.height / 960, 0, 0)
    c.imageSmoothingQuality = 'high'
    c.direction = 'ltr'
    c.textAlign = 'left'
    rect([0, 0, 540, 960], black)
    scene(frame, video)
    const pos = (t - 4.15) / 0.147

    if (Math.abs(pos) <= 1)
      tr([270 + pos * 620, 480], 1, () => rect([-322, -600, 644, 1200], orange), -0.071)
  } finally {
    c.restore()
  }
}
