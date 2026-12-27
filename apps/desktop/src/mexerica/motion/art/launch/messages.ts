import {
  PI,
  sin,
  cos,
  ink,
  leaf,
  lime,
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

function userBadge(f: Frame, name: string, x: number, y: number, color: string) {
  const { dot, type } = f

  dot(x, y, 22, color)
  type(name, [x, y], [21, ink, 1000], [34])
}
function ticks(f: Frame, x: number, y: number) {
  const { path } = f

  path(`M${String(x)} ${String(y)}l5 5 12-13m-9 8 5 5 12-13`, null, leaf, 2.6)
}
function heart(f: Frame, [x, y]: [number, number], r: number, rot: number, col: string) {
  const { layer, path } = f

  layer([x, y, rot, r], () =>
    path(
      'M0 1 C-.18 .78 -1 .36 -1 -.29 C-1 -.81 -.43 -1.1 0 -.62 C.46 -1.1 1 -.83 1 -.29 C1 .3 .31 .7 0 1Z',
      col,
    ),
  )
}
function sender(f: Frame, tag: string, [x, y]: [number, number], fg: string, initial: string) {
  const { type } = f

  userBadge(f, initial, x + 58, y - 2, fg)
  type(tag, [x + 22, y], [21, ink, 880], [128, 'right'])
}
export function showing(f: Frame, t: number) {
  const { g, layer, box, dot, path, type, img, bloom, point, paper, text } = f

  const enter = out(t, 4.92, 0.41)
  const [first, second] = lines(text('pedido'), 0.6)
  const send = smooth(t, 5.13, 0.42)

  layer([0, 50 * (1 - enter), 0, 1], () => {
    sender(f, 'Dani', [391, 148], purple, 'D')
    layer(
      [0, 36 * (1 - send), 0, 1],
      () => {
        box([91, 181, 372, 114], '#ffe1bd', [22, 4, 22, 22])
        type(first, [114, 216], [32, ink, 870], [324, 'left'])
        type(second, [114, 258], [32, ink, 870], [300, 'left'])
        ticks(f, 410, 264)
      },
      enter,
    )
  })
  const ask = pop(t, 6.84, 0.42)
  const wait = at(t, 6.3, 0.4)
  const working = t > 6.58 ? 'lume-trabalhando-2' : 'lume-trabalhando-1'

  layer(
    [0, 12 * (1 - wait), 0, 1],
    () => {
      img(ask > 0.2 ? 'lume-livre-1' : working, 52, 350, 66)
      type('Lume', [97, 348], [24, ink, 980], [93, 'left'])
      box([170, 332, 54, 31], '#f0e1fb', 16)
      type('BOT', [197, 348], [17, '#552787', 1000], [41])
      box([86, 385, 110 + 262 * ask, 76], '#fff6e7', [5, 19, 19, 19], '#e5d3bc', 1)
      if (ask < 0.55) {
        for (let i = 0; i < 3; i++) dot(119 + i * 20, 423 + 4 * cos(18 * t + i * 2), 5, ink)
      } else type(text('pergunta'), [109, 423], [33, ink, 930], [331, 'left'])
    },
    wait,
  )
  const p = out(t, 8.3, 0.39)

  layer(
    [0, 55 * (1 - p), 0, 1],
    () => {
      sender(f, 'Caio', [391, 508], lime, 'C')
      box([103, 543, 360, 80], '#e7efca', [22, 5, 22, 22])
      type(text('resposta'), [126, 582], [32, ink, 900], [261, 'left'])
      bloom([420, 583], 21, '#ff9824', t * 0.65, 11)
      dot(420, 583, 9, butter)
    },
    p,
  )
  const reply = out(t, 9.82, 0.43)

  layer(
    [0, (1 - reply) * 36, 0, 1],
    () => {
      img('lume-livre-1', 50, 704, 65)
      box([89, 649, 372, 105], '#fff6e7', [5, 18, 18, 18], '#dccbb8', 1)
      box([105, 660, 63, 82], green, 4)
      g.drawImage(paper, 105, 660, 63, 82)
      type(text('arquivo'), [192, 688], [31, ink, 985], [214, 'left'])
      type('Lume   ·   PDF', [192, 724], [19, '#7b6250', 780], [194, 'left'])
      path('M402 709l22-22m-21 0h21v21', null, leaf, 3.4)
    },
    reply,
  )
  if (t > 10.37) {
    const travel = smooth(t, 10.37, 0.71)

    point(523 - 120 * travel, 798 - 85 * travel - 35 * sin(PI * travel), t, 11.1)
  }
}
export function result(f: Frame, t: number) {
  const { g, layer, box, dot, type, img, paper, text } = f

  const k = out(t, 15.78, 0.36)

  img('lume-livre-1', 50, 157, 65)
  type('Lume', [98, 156], [25, ink, 1000], [97, 'left'])
  box([167, 139, 53, 32], '#eadbff', 15)
  type('BOT', [193, 156], [17, '#522784', 1000], [42])
  box([88, 195, 322, 409], '#ffefd1', 16)
  g.drawImage(paper, 99, 206, 300, 388)
  const x = 410,
    y = 569

  layer([x, y, 0.1, pop(t, 15.34, 0.42)], () => {
    dot(0, 0, 45, '#ffcfdb')
    heart(f, [0, 0], 26, -0.12, '#dc3926')
  })
  const receive = pop(t, 15.78, 0.52)

  layer(
    [0, 54 * (1 - receive), 0, 1],
    () => {
      sender(f, 'Dani', [391, 644], purple, 'D')
      box([135, 673, 326, 79], '#ffe1bd', [19, 5, 19, 19])
      type(text('reacao'), [165, 711], [36, ink, 980], [236, 'left'])
      ticks(f, 410, 722)
    },
    k * receive,
  )
}
