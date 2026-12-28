import {
  sin,
  tau,
  ink,
  cream,
  orange,
  leaf,
  butter,
  green,
  purple,
  at,
  smooth,
  out,
  pop,
  lines,
} from './paint'

import type { Frame } from './paint'

// The invitation and the site share the same art, so the deliverables read as one event.
function invitation(f: Frame, t: number) {
  const { layer, box, oval, dot, line, type, fruit, flower, event } = f

  box([-206, -265, 412, 530], '#a64318', 9)
  box([-210, -274, 412, 530], cream, 9)
  box([-199, -262, 390, 506], null, 6, leaf, 2.5)
  for (let i = 0; i < 12; i++) {
    const x = -199 + i * 32.5

    box([x, -262, 32.5, 37], i % 2 ? orange : leaf, 1)
    oval(x + 16.25, -225, 16.25, 12, i % 2 ? orange : leaf)
  }
  type('VOCÊ É NOSSO CONVIDADO', [-4, -177], [19, leaf, 1000], [339, 'center', 'N', 0.058])
  type(f.name[0], [-4, -113], [69, leaf, 900], [348, 'center', 'F', -0.03])
  type(f.name[1], [-4, -35], [92, leaf, 900], [345, 'center', 'F', -0.033])
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 66 - 4

    layer(
      [x, 69 + 6 * sin(t * 8 + i * 1.3), -0.35 + i * 0.19, pop(t, 0.15 + i * 0.065, 0.35)],
      () => {
        if (i % 2) flower(0, 0, 39, '#f686aa')
        else fruit(0, 0, 35)
      },
    )
  }
  for (const side of [-1, 1]) dot(-4 + side * 206, 135, 17, butter)
  for (let i = 0; i < 17; i++) line([-179 + i * 21, 135, -168 + i * 21, 135], leaf, 1.6)
  type(event.quando, [-4, 172], [37, ink, 980], [355])
  type(event.local, [-4, 215], [26, ink, 800], [355])
}
function website(f: Frame, t: number) {
  const { g, layer, box, dot, path, line, type, fruit, point, event } = f

  box([-221, -197, 449, 417], '#3e2154', 18)
  box([-226, -207, 452, 416], cream, 18, ink, 2.7)
  line([-226, -161, 226, -161], ink, 2)
  for (let i = 0; i < 3; i++) dot(-203 + i * 19, -184, 5.9, [orange, butter, green][i])
  box([-92, -195, 233, 23], '#f2e4c9', 12)
  dot(-76, -184, 4, leaf)
  type(event.nome, [23, -184], [15, leaf, 920], [176])
  const stage = out(t, 0.09, 0.46)

  layer(
    [0, 19 * (1 - stage), 0, 1],
    () => {
      type(f.name[0], [-52, -100], [55, leaf, 900], [257, 'center', 'F', -0.03])
      type(f.name[1], [-52, -37], [75, leaf, 900], [268, 'center', 'F', -0.033])
      fruit(133, -48, 51, t * 0.19)
      type(
        `${event.quando.replace(', às ', ' · ')} · ${event.local}`,
        [0, 45],
        [28, leaf, 955],
        [395],
      )
      box([-122, 87, 244, 64], leaf, 33)
      type('Ver o mapa', [-16, 118], [29, cream, 960], [160])
      path('M78 128l19-19m-19 0h19v19', null, cream, 3)
    },
    stage,
  )
  if (t > 0.43) {
    const k = smooth(t, 0.43, 0.55)

    point(224 - 137 * k, 216 - 92 * k, t, 1.0)
    const click = at(t, 0.99, 0.23)

    if (click > 0 && click < 1) {
      g.strokeStyle = orange
      g.lineWidth = 4
      g.beginPath()
      g.arc(87, 124, 36 * click, 0, tau)
      g.stroke()
    }
  }
}
export function extras(f: Frame, t: number) {
  const { layer, dot, type, bg, L, text } = f

  const site = t >= 19
  const [first, second] = lines(text(site ? 'site' : 'convite'), site ? 0.54 : 0.42)
  const local = t - (site ? 19 : 17.5)
  const scale = pop(local, -0.095, 0.48)

  bg(site ? purple : butter)
  const x = L ? 211 : 270
  const y = L ? 242 : 149

  layer([x, y, -0.03, 0.97 + 0.03 * scale], () => {
    type(first, [0, -38], [site ? 58 : 64, ink, 1000], [L ? 351 : 458])
    type(second, [0, 38], [81, leaf, 900], [L ? 373 : 437, 'center', 'F', -0.035])
  })
  card(f, site, local, scale)
  mascot(f, t, site, local)
  if (site && local > 1.14) {
    const k = smooth(local, 1.14, 0.36)

    dot((L ? 684 : 270) + 70, (L ? 268 : 521) + 115, k * 1160, leaf)
  }
}

function card(f: Frame, site: boolean, local: number, scale: number) {
  const { layer, L } = f
  const px = L ? 684 : 270,
    py = L ? 268 : 521
  const [landscape, portrait] = site ? [1.01, 0.956] : [0.84, 0.945]
  const st = L ? landscape : portrait

  layer(
    [
      px,
      py + (1 - scale) * 276,
      (site ? -0.036 : 0.05) + 0.18 * (1 - scale) - 0.033 * local,
      scale * st,
    ],
    () => {
      if (site) website(f, local)
      else invitation(f, local)
    },
  )
}

function mascot(f: Frame, t: number, site: boolean, local: number) {
  const { layer, img, L } = f
  const actor = site ? 'developer' : 'marketing'
  const a = pop(local, 0.05, 0.38)

  const [actorX, actorY] = site ? [106, 741] : [423, 788]

  layer([L ? 210 : actorX, L ? 408 : actorY, 0.12 * sin(t * 4), a], () => {
    img(actor + (local > 0.6 ? '-comemorar' : '-acenar'), 0, 0, L ? 187 : 137)
  })
}
