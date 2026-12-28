import { sin, ink, cream, orange, leaf, butter, green, purple, smooth, pop } from './paint'

import type { Frame } from './paint'

function tree(f: Frame, x: number, y: number, s: number, color = leaf) {
  const { layer, box, oval, dot, line } = f

  layer([x, y, 0, s], () => {
    oval(6, 8, 24, 7, '#4563293f')
    box([-4, -30, 8, 36], '#744226', 2)
    oval(0, -44, 24, 30, color)
    dot(-8, -42, 16, color)
    line([0, -48, 0, -13], '#274725', 2.7)
    line([0, -32, 9, -41], '#274725', 2.4)
    line([0, -25, -9, -35], '#274725', 2.4)
    for (const [a, b] of [
      [-11, -52],
      [10, -61],
      [14, -34],
    ])
      dot(a, b, 4.4, butter)
  })
}
function booth(
  f: Frame,
  [x, y, scale]: [number, number, number],
  col: string,
  index: number,
  t: number,
) {
  const { layer, box, oval, path, line, type, fruit, flower } = f

  const up = pop(t, 0.3 + index * 0.22, 0.48)

  if (!up) return
  layer([x, y, 0, up * scale], () => {
    oval(7, 0, 82, 12, '#355c3644')
    box([-60, -111, 120, 107], cream, 1)
    box([-60, -91, 120, 47], '#653525')
    box([-68, -46, 136, 45], col, 2)
    box([-71, -51, 142, 8], ink, 1)
    for (let i = -2; i <= 2; i++) {
      const n = i + 2

      if (index === 1) {
        box([i * 22 - 6, -69, 12, 18], cream, 2)
        box([i * 22 - 3, -76, 6, 8], butter, 2)
      } else if (index === 2) {
        line([i * 23, -52, i * 23, -71], green, 4)
        flower(i * 23, -74, 11, [purple, cream, butter][n % 3])
      } else fruit(i * 21, -60 - (i % 2 === 0 ? 2 : 0), 10, i * 0.16)
    }
    for (let i = 0; i < 9; i++) {
      const x0 = -58 + (i * 116) / 9,
        x1 = -74 + (i * 148) / 9
      const fabric = i % 2 ? cream : col

      path(`M${String(x0)} -136h13.3L${String(x1 + 16.9)} -94H${String(x1)}Z`, fabric)
      box([x1, -95, 16.7, 18], i % 2 ? '#eee3bd' : col, [0, 0, 10, 10])
    }
    line([-58, -136, 58, -136], ink, 3)
    line([-66, -3, 66, -3], ink, 3)
    for (let i = 0; i < 5; i++) line([-50 + 25 * i, -36, -50 + 25 * i, -11], '#00000019', 2)
    if (index === 0) {
      box([-4, -170, 5, 35], ink, 1)
      path('M0 -171l40 10 -40 13Z', orange)
      box([-50, -41, 100, 33], cream, 17)
      type('FRUTAS', [0, -24], [17, ink, 1000], [84])
    } else type(index === 1 ? 'CAFÉ' : 'FLORES', [0, -23], [20, cream, 1000], [98])
  })
}
export function town(f: Frame, t: number) {
  const { g, layer, box, path, line, type, fruit, flower } = f

  // Block print, no generated lettering.
  box([0, 0, 510, 660], '#fff3d4')
  box([13, 13, 484, 634], null, 1, '#315739', 2)
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      const x = 26 + 458 * i,
        y = 27 + 605 * j

      line([x - 5, y, x + 5, y], leaf, 1.5)
      line([x, y - 5, x, y + 5], leaf, 1.5)
    }
  }
  type(f.name[0], [47, 77], [62, leaf, 900], [308, 'left', 'F', -0.058])
  type(f.name[1], [43, 151], [93, leaf, 900], [327, 'left', 'F', -0.058])
  layer([400, 111, -0.28, 1], () => {
    fruit(0, 0, 54)
    flower(39, 29, 21, cream)
  })
  g.save()
  box([28, 216, 454, 396], null, 13)
  g.clip()
  box([28, 216, 454, 396], '#bcd987')
  path('M23 219H325L80 570H20Z', '#a6c96a')
  path('M377 464L489 427V607H241Z', '#9ec26d')
  path('M-55 400Q92 290 224 451T530 521', null, '#fbeac2', 53)
  path('M43 579L427 245 M221 182L440 610', null, '#fbeac2', 48)
  path('M-44 279L508 395 M254 440L198 637', null, '#fbeac2', 28)
  path('M30 237Q77 362 178 342T475 286', null, '#538a5d', 2.5)
  for (let i = 0; i < 14; i++) {
    const u = i / 13,
      x = 40 + 426 * u,
      y = 227 + 98 * sin(u * 2.9) + u * 39

    if (x < 155 || x > 347) flower(x, y, 5, [cream, butter, orange][i % 3])
  }
  for (const [x, y, r] of [
    [51, 414, 0.71],
    [83, 454, 0.58],
    [59, 490, 0.8],
    [233, 287, 0.76],
    [439, 548, 0.84],
    [400, 567, 0.56],
    [159, 602, 0.72],
    [273, 588, 0.83],
    [303, 594, 0.58],
  ])
    tree(f, x, y, r)
  route(f, t)
  g.restore()
  const lineY = 624

  for (let i = 0; i < 22; i++) box([40 + i * 20, lineY, 12, 7], i % 2 ? orange : leaf)
}

function route(f: Frame, t: number) {
  const { g, layer, box, dot, path, type, event } = f
  // Draw the actual route from the entrance to the orange stall.
  const road =
    'M117 509 C140 499 167 476 188 453 Q206 435 225 441 L262 450 Q278 456 293 439 L348 400'
  const traveled = smooth(t, 1.18, 1.12)

  if (traveled > 0) {
    g.save()
    g.setLineDash([traveled * 286, 572])
    path(road, null, cream, 25)
    path(road, null, orange, 14)
    g.restore()
  }
  if (traveled > 0.45) path('M239 434l16 14 -21 5Z', ink)
  booth(f, [136, 376, 0.91], leaf, 1, t)
  booth(f, [353, 530, 0.72], '#c84536', 2, t)
  booth(f, [373, 381, 1.18], orange, 0, t)
  const open = pop(t, 0.96, 0.44)

  layer([117, 515, -0.04, 0.89 * open], () => {
    path('M0 0 C-8 -14 -30 -30 -30 -52 A30 30 0 1 1 30 -52 C30 -31 9 -15 0 0Z', orange, ink, 3.4)
    dot(0, -52, 11, cream)
  })
  const hit = pop(t, 2.19, 0.42)

  if (hit) {
    layer([368, 406, -0.08, hit], () => {
      box([-58, -17, 116, 34], leaf, 19)
      type('É aqui!', [0, 0], [23, cream, 980], [99])
    })
  }
  box([43, 536, 229, 56], cream, 11, leaf, 2)
  type(event.local, [158, 564], [31, leaf, 1000], [196])
  box([55, 505, 125, 35], leaf, 18)
  type('ENTRADA', [117, 523], [18, cream, 970], [105, 'center', 'N', 0.045])
}
