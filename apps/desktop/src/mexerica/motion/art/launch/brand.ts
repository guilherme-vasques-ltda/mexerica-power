import {
  PI,
  sin,
  cos,
  tau,
  ink,
  cream,
  orange,
  leaf,
  butter,
  purple,
  at,
  smooth,
  out,
  pop,
  lines,
} from './paint'

import type { Frame } from './paint'

// A new arrival on each beat. Their shared podium is also the orange iris into the logo.
function castMember(
  f: Frame,
  name: string,
  [x, y, size]: [number, number, number],
  [delay, sign]: [number, number],
  t: number,
) {
  const { layer, oval, img } = f

  const p = at(t, delay, 0.54)

  if (p <= 0) return
  const enter = pop(t, delay, 0.52)
  const jump = Math.sin(PI * at(t, delay + 0.29, 0.32)) * size * 0.055
  const land = Math.sin(PI * at(t, delay + 0.2, 0.1))
  const idle = Math.sin(3.8 * t + delay * 9) * size * 0.011
  const rot = (1 - enter) * sign * 0.42 + sign * 0.067 + sin(t * 2.2 + delay) * 0.022
  const s = 0.7 + 0.3 * enter
  const cy = y + size * 0.79 * (1 - enter) - jump + idle + land * size * 0.024

  oval(x, y + size * 0.416, size * 0.31 * s, size * 0.043 * s, '#59241230')
  layer(
    [x, cy, rot, s],
    () => {
      img(name + (t > delay + 0.45 && t < delay + 0.96 ? '-comemorar' : '-acenar'), 0, 0, size)
    },
    out(t, delay, 0.18),
  )
}
export function opening(f: Frame, t: number) {
  const { g, layer, box, oval, dot, type, img, bloom, sprout, bg, L, W, H, text } = f

  bg(cream)
  const push = smooth(t, 2.19, 0.44)
  const cx = L ? 672 : 270,
    cy = L ? 326 : 636
  const r = L ? 264 : 330
  const [first, second] = lines(text('gancho'))
  const headline = L ? 224 : 270

  layer([cx, cy + 35, 0, r * (0.72 + 0.28 * out(t, -0.15, 0.68))], () => {
    for (let i = 0; i < 26; i++) {
      g.rotate(tau / 26)
      oval(0, -0.88, 0.137, 0.15, '#ffb238')
    }
    dot(0, 0, 0.938, '#ffb238')
    dot(0, 0, 0.795, orange)
  })
  const a = L ? 0.94 : 0.915
  const headlineY = L ? 197 : 168
  const intro = out(t, -0.18, 0.48)

  layer([headline, headlineY + 29 * (1 - intro), -0.036, 0.98 + 0.02 * intro], () => {
    type(first, [0, 0], [L ? 99 : 111, ink, 1000], [L ? 386 : 460])
  })
  const reveal = pop(t, 0.18, 0.52)

  layer([headline, L ? 299 : 285, -0.036, reveal], () => {
    type(second, [0, 0], [L ? 101 : 122, leaf, 900], [L ? 396 : 458, 'center', 'F', -0.012])
  })
  const cx2 = L ? 57 : 66,
    cy2 = L ? 100 : 66

  layer([cx2, cy2, -0.35, 0.7 + 0.3 * intro], () => sprout(0, 12, 0.58, 0.09))
  const starX = L ? 400 : 466

  bloom([starX, L ? 377 : 359], 22 * pop(t, 0.49, 0.4), orange, t * 0.6, 10)
  // Middle and foreground rows overlap in depth in the same order in both crops.
  layer([cx, cy, 0, a], () => {
    castMember(f, 'developer', [-119, -94, 187], [0.44, -1], t)
    castMember(f, 'colheitor', [111, -117, 179], [0.73, 1], t)
    castMember(f, 'vendas', [-179, 41, 199], [0.96, -1], t)
    castMember(f, 'designer', [178, 43, 204], [1.22, 1], t)
    const y = L ? 26 : 30
    const hop = -Math.sin(at(t, 1.41, 0.47) * PI) * 29

    oval(0, y + 134, 125, 14, '#4b250531')
    layer([0, y + hop, -0.05 + 0.05 * sin(t * 4), 1], () => {
      img(t > 1.5 ? 'base-comemorar' : 'base-acenar', 0, 0, 312)
    })
    for (let j = 0; j < 14; j++) {
      const u = at(t, 1.47 + (j % 3) * 0.04, 0.88)
      const ang = (j / 13) * 3.9 - 3.52
      const d = 115 + 176 * u

      layer([d * cos(ang), d * sin(ang) + 105 * u * u, u * 7 + j, Math.sin(PI * u)], () => {
        box([-5, -13, 10, 26], [leaf, cream, purple, orange][j % 4], 2)
      })
    }
  })
  if (push) dot(cx, cy, Math.hypot(W, H) * push, leaf)
}
export function brand(f: Frame, t: number, end = false) {
  const { layer, box, dot, path, type, img, bloom, sprout, fruit, bg, L, W, H, event, text } = f

  const w = W / 2,
    h = H / 2
  const s = t - (end ? 20.5 : 2.55)

  bg(leaf)
  const reveal = out(s, -0.06, 0.5)
  const rad = (L ? 421 : 354) * reveal

  // Flat die-cut paper layers mirror the printed map.
  for (let j = 0; j < 14; j++) {
    const angle = (tau * j) / 14 + 0.12 * sin(0.55 * s)
    const x = w + cos(angle) * rad * 1.1,
      y = h + sin(angle) * rad * 1.1

    layer([x, y, angle + 0.65, 0.86 + 0.09 * sin(j + s * 2)], () => {
      if (j % 3 === 0) fruit(0, 0, L ? 65 : 59, angle * 0.45)
      else if (j % 3 === 1) bloom([0, 0], 61, butter, s * 0.4, 10)
      else sprout(0, 0, 1.2, angle * 0.52, '#85af4a')
    })
  }
  // The ticket is big enough to give the wordmark a clear, undistorted field.
  const radius = L ? 347 : 300

  layer([w, h, 0, reveal], () => {
    for (let i = 0; i < 22; i++) {
      const q = (tau * i) / 22 - 0.05 * s

      dot(cos(q) * radius * 0.9, sin(q) * radius * 0.9, radius * 0.166, cream)
    }
    dot(0, 0, radius * 0.932, cream)
  })
  const width = L ? 500 : 428
  const arrival = pop(s, -0.01, 0.55)

  layer([w, h - (end ? 43 : 38), -0.034 * (1 - arrival), arrival], () => img('claro', 0, 0, width))
  if (!end) {
    const [first, second] = lines(text('promessa'))
    const show = out(s, 0.085, 0.28)

    layer([w, h - 157, -0.052, pop(s, -0.07, 0.39)], () =>
      type('Chegou o', [0, 0], [47, leaf, 850], [295, 'center', 'F', -0.018]),
    )
    layer(
      [w, h + 79 + 20 * (1 - show), 0, 1],
      () => {
        type(first, [0, 0], [38, ink, 960], [450])
        type(second, [0, 44], [38, ink, 960], [423])
      },
      show,
    )
    const wipe = smooth(t, 4.68, 0.4)

    if (wipe) box([-5, H + 3 - (H + 12) * wipe, W + 10, H + 20], '#f6edd6', 35)
  } else {
    const k = out(s, 0.28, 0.44)

    layer([w, h - 167, -0.058, pop(s, 0, 0.48)], () => {
      box([-117, -19, 234, 38], leaf, 20)
      type('LANÇAMENTO', [0, 0], [20, cream, 950], [207, 'center', 'N', 0.012])
    })
    layer(
      [w, h + 69 + 18 * (1 - k), 0, 1],
      () => {
        type(text('assinatura'), [0, 0], [L ? 43 : 40, ink, 1000], [425])
        box([-172, 46, 344, 68], orange, 32)
        type(event.url, [-15, 80], [38, ink, 950], [265])
        path('M123 93l23-23m-23 0h23v23', null, ink, 3.5)
      },
      k,
    )
  }
}
