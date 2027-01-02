import { black, off, orange, posterBox, ease as e, smooth as m, pulsoCopy } from './pulsoPaint'

import type { PulsoFrame } from './pulsoPaint'

const sand = '#ded4c3'

function requestLines(message: string) {
  if (message === pulsoCopy.pedido) return ['Palco 05.', 'Corrijam o cartaz', 'e o post.']
  const words = message.split(/\s+/u)
  const target = Math.ceil(message.length / 3)
  const lines: string[] = []
  let line = ''

  for (const word of words) {
    if (line && line.length + word.length / 2 >= target && lines.length < 2) {
      lines.push(line)
      line = ''
    }
    line = line ? `${line} ${word}` : word
  }

  return [...lines, line]
}

function chatBar({ logo, dots, rect }: PulsoFrame) {
  logo(42, 78, 184)
  dots(491, 113, 4, orange)
  dots(476, 113, 4, orange)
  dots(461, 113, 4, orange)
  rect([42, 153, 456, 1], '#ffffff3d')
}

function stamp({ dots, label }: PulsoFrame, x: number, y: number, s: number, tag: string) {
  dots(x, y, s / 2, '#503829')
  label(tag, [x, y + 1], [s * 0.42, off, 910], ['center'])
}

export function chat(frame: PulsoFrame) {
  const { t, rect, tr, photo, label, dots, stroke, cursor, asset, text } = frame

  rect([0, 0, 540, 960], black)
  chatBar(frame)
  const intro = e(t, 4.1, 0.44)

  tr(
    [44, 194 + 16 * (1 - intro)],
    1,
    () => {
      photo([0, 0, 85, 151], asset('antes'), 4)
      label('PULSO', [107, 48], [34, off, 990])
      label('Cartaz e post', [107, 90], [23, '#b9b3a8', 710])
    },
    0,
    intro,
  )
  const y = 468 + 52 * (1 - e(t, 4.05, 0.41)),
    sent = m(t, 6.27, 0.25)

  tr([270, y - 52 * sent], 1 - 0.045 * sent, () => {
    stamp(frame, -201, -69, 45, 'LU')
    label('Lu', [-166, -69], [24, off, 900])
    label('Produção', [-120, -68], [25, '#b9b3a8', 730])
    rect([-230, -20, 460, 260], sent > 0.5 ? '#492d21' : '#262622', 24, '#51493e')
    const lines = requestLines(text('pedido'))

    for (let i = 0; i < lines.length; i++) {
      const v = e(t, 4.25 + i * 0.27, 0.32)

      tr(
        [-204, 34 + i * 55 + 21 * (1 - v)],
        1,
        () => label(lines[i], [0, 0], [46, i === 0 ? '#ff873c' : off, 895], ['left', 396]),
        0,
        v,
      )
    }
    dots(174, 183, 31, orange)
    if (sent < 0.5) stroke('M174 195v-26m-11 11l11-11 11 11', black, 3.5)
    else stroke('M161 182l9 10 17-19', black, 4)
  })
  const hit = m(t, 5.71, 0.57)

  if (t > 5.71 && t < 6.43) cursor(511 - 68 * hit, 892 - 238 * hit, 6.3)
  if (sent) {
    dots(56, 765, 4, orange)
    dots(75, 765, 4, orange)
    dots(94, 765, 4, orange)
  }
}

const paper = [19, 54, 90, 160] as const

function poster(frame: PulsoFrame, changed: boolean) {
  const { t, rect, photo, label, asset, bold, stroke } = frame
  const lift = m(t, 7.83, 0.32)

  photo([...paper], asset(changed ? 'depois' : 'antes'), 4)
  label('Cartaz', [132, 87], [32, off, 875])
  rect([130, 122, 249, 79], changed ? orange : '#393936', 7)
  label('PALCO', [144, 163], [36, changed ? black : sand, 970], ['left', 127])
  bold(changed ? '05' : '02', [280, 136, 85, 53], changed ? black : sand)
  if (!changed && lift > 0)
    stroke(`M278 191L${String(278 + 90 * lift)} ${String(191 - 58 * lift)}`, orange, 6)
}

function post({ t, rect, label, text, stroke }: PulsoFrame, changed: boolean) {
  label('Post', [22, 86], [32, off, 875])
  label(text('prova'), [21, 133], [40, off, 920], ['left', 354])
  label('PULSO no', [22, 184], [32, off, 760])
  rect([176, 155, 203, 57], changed ? orange : '#373632', 7)
  label(
    changed ? 'Palco 05.' : 'Palco 02.',
    [278, 185],
    [36, changed ? black : sand, 915],
    ['center', 181],
  )
  const lift = m(t, 9.19, 0.37)

  if (!changed && lift) stroke(`M303 201l${String(54 * lift)} ${String(-37 * lift)}`, orange, 5)
}

// Follow the two phrases of the recorded take. Each action gets its own beat.
function response(frame: PulsoFrame, i: number) {
  const { t, rect, label, tr, stroke, dots } = frame
  const at = i ? 9.6 : 8.2
  const changed = t >= at
  const on = e(t, 7.01 + i * 0.15, 0.46)
  const next = m(t, 8.53, 0.55)
  const both = m(t, 10.23, 0.58)
  const focus = (i ? next : 1 - next) * (1 - both)
  const dim = (i ? 1 - next : next) * (1 - both)
  const hit = Math.sin(Math.PI * m(t, at, 0.3))
  const drift = m(t, at - 0.95, 1.36)
  const scale = 1 + (0.087 + 0.04 * drift) * focus - 0.135 * dim + 0.02 * hit
  const x = 281 - 201 * scale + 60 * (1 - on)
  const y = i ? 458 + (21 - 55 * next) * (1 - both) : 207
  const travel = m(t, at - 0.86, 0.84)
  const distance = y + 26 - 191

  stroke(`M35 190v${String(distance)}H${String(x)}`, '#87411f', 3)
  if (travel > 0) {
    stroke(`M35 190v${String(distance * travel)}`, orange, 4)
    dots(35, 190 + distance * travel, 6 + hit * 6, orange)
  }

  tr(
    [x, y],
    scale,
    () => {
      rect([0, 0, 402, 230], '#26241f', 20, focus > 0.45 ? '#915033' : '#46413b', 1.5)
      dots(24, 30, 5, orange)
      label(i ? 'Bot de redação' : 'Bot de design', [39, 31], [24, '#ffa36b', 835])
      if (i) post(frame, changed)
      else poster(frame, changed)
      if (changed) {
        const check = e(t, at, 0.32)

        tr([362, 31], check, () => stroke('M-12 0l8 8 16-18', '#c5f891', 4))
        if (hit) rect([0, 0, 402, 230], null, 20, `rgba(255,109,30,${String(hit)})`, 4)
      }
    },
    0,
    on * (1 - 0.62 * dim),
  )
}

export function split(frame: PulsoFrame) {
  const { t, rect, tr, label, stroke, cursor, text, logo, dots, photo, asset } = frame

  rect([0, 0, 540, 960], black)
  logo(40, 62, 173)
  dots(477, 87, 5, orange)
  dots(459, 87, 5, orange)
  dots(441, 87, 5, orange)
  const intro = e(t, 6.94, 0.48)

  tr(
    [32, 126 + 18 * (1 - intro)],
    1,
    () => {
      rect([0, 0, 466, 66], '#502d1c', 18)
      label(text('pedido'), [19, 34], [27, off, 825], ['left', 428])
    },
    0,
    intro,
  )
  for (const i of [1, 0]) response(frame, i)
  const k = e(t, 10.57, 0.51)
  const approved = m(t, 12.12, 0.19)

  tr(
    [78, 699 + 48 * (1 - k)],
    1,
    () => {
      stamp(frame, 26, 32, 49, 'BI')
      label('Bia', [62, 33], [27, off, 810])
      rect([133, 0, 269, 65], approved > 0.2 ? '#b1ec94' : off, 33)
      label(
        approved > 0.2 ? text('aceite') : 'Aprovar',
        [268, 34],
        [29, black, 915],
        ['center', 236],
      )
    },
    0,
    k,
  )
  if (t > 10.96 && t < 12.39) {
    const v = m(t, 10.96, 1.08)

    cursor(552 - 142 * v, 635 + 95 * v + Math.sin(v * Math.PI) * 42, 12.13)
  }
  const reveal = m(t, 12.45, 0.39)

  if (reveal) {
    const w = 90 + (540 * posterBox.scale - 90) * reveal
    const h = 160 + (960 * posterBox.scale - 160) * reveal
    const x = 99 * (1 - reveal) + posterBox.left * reveal
    const y = 261 * (1 - reveal) + posterBox.top * reveal

    tr([0, 0], 1, () => rect([0, 0, 540, 960], black), 0, reveal)
    photo([x, y, w, h], asset('depois'), 4 * (1 - reveal))
    if (reveal < 1) stroke(`M${String(x)} ${String(y)}h${String(w)}`, orange, 3)
  }
}
