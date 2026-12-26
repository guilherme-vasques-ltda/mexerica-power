import { at, out, smooth, pop } from '../launch/paint'
import { burst } from './print'
import type { Print } from './print'

function volume(p: Print, x: number, h: number, w: number, i: number, angle: number, lift = 0) {
  const { g, layer, box, line, star, flower, ink, mint, red, gold, paper, black } = p
  const colors = [red, mint, '#a18ad9', gold, paper, red, '#428b81', gold, paper, red]
  const color = colors[i % 10]
  const mark = [0, 5, 9, 6].includes(i % 10) ? paper : ink

  layer([x, lift, angle, 1], () => {
    const b = -w / 2

    box([b - 2, -h, w + 2, h], black, 6)
    box([b, -h, w - 1, h - 1], color, [6, 5, 3, 3])
    const shade = g.createLinearGradient(b, 0, -b, 0)

    shade.addColorStop(0, '#00000038')
    shade.addColorStop(0.12, '#fff8de26')
    shade.addColorStop(0.42, '#fff8de00')
    shade.addColorStop(0.9, '#20100917')
    shade.addColorStop(1, '#00000062')
    box([b, -h, w - 1, h], shade, 5)
    const edge = w * 0.37

    for (const pos of [-h + 13, -h + 19, -29, -23]) line([-edge, pos, edge, pos], mark, 1.5)
    if (i % 4 === 1) {
      for (let j = 0; j < 8; j++)
        p.path(
          'M' +
            String(-edge) +
            ' ' +
            String(-h + 52 + j * 27) +
            ' q11 -19 ' +
            String(edge) +
            ' 0 t' +
            String(edge) +
            ' 0',
          null,
          mark,
          3,
        )
    } else if (i % 4 === 2) {
      for (let j = 0; j < 4; j++) flower(0, -h + 60 + (j * (h - 117)) / 3, w * 0.33, mark, j * 0.54)
    } else {
      box([b + 6, -h + 32, w - 13, h - 84], null, 4, mark, 1.8)
      star(0, -h + 67, w * 0.23, mark)
      for (const k of [-1, 0, 1])
        line([k * w * 0.13, -h + 105, k * w * 0.13, -85], mark, k === 0 ? 4 : 1.5)
      p.dot(0, -67, 5, mark)
    }
    if (i === 0) {
      box([-w * 0.3, -h + 28, w * 0.6, h - 70], red)
      for (let j = 0; j < 3; j++) flower(0, -h + 72 + (j * (h - 150)) / 2, 17, paper, j)
      p.path('M4 ' + String(-h + 5) + ' h19 v92 l-10 -11 -9 11Z', gold)
    }
  })
}
export function shelf(p: Print, t: number, closing: boolean, wide: boolean, quick = false) {
  const { layer, box, line, paper, black, gold, red } = p
  const arrival = closing ? smooth(t, 0.17, 0.59) : 0
  const tilt = (closing ? 1 : pop(t, 0.14, 0.52)) * (1 - arrival)
  const shock = closing ? Math.sin(at(t, 0.56, 0.35) * Math.PI) * 5 : 0
  const scale = wide ? 0.74 : 1

  layer([wide ? 480 : 270, (wide ? 457 : 764) + shock, 0, scale], () => {
    box([-760, -405, 1520, 409], '#02171945', 9)
    box([-47, -358, 94, 357], '#05181d', 4)
    for (let k = 0; k < 12; k++) {
      line([-37, -351 + k * 30, -37, -335 + k * 30], '#f9dc974f', 1.5)
      line([37, -351 + k * 30, 37, -335 + k * 30], '#f9dc974f', 1.5)
    }
    const heights = [321, 368, 303, 346, 377, 320, 357, 306, 368, 340]

    for (const side of [-1, 1]) {
      let edge = 46

      for (let j = 0; j < (quick && wide ? 13 : 10); j++) {
        const i = side === 1 ? j + 3 : j + 1
        const w = [69, 52, 81, 63, 58][i % 5]
        const h = heights[(i * 3 + j) % 10]
        const angle = -side * (j === 0 ? 0.082 * tilt : j === 1 ? 0.026 * tilt : 0)
        const y = closing ? 0 : -40 * (1 - out(t, 0, 0.26 + j * 0.032))

        volume(p, side * (edge + w / 2), h, w, i, angle, y)
        edge += w + 1
      }
    }
    if (closing) {
      const land = at(t, 0.07, 0.53)
      const y = -1070 * (1 - land * land) - 15 * Math.sin(Math.PI * at(t, 0.6, 0.18))

      volume(p, 0, 364, 88, 0, 0.19 * (1 - arrival), y)
    }
    box([-770, 0, 1540, 38], black)
    box([-770, 1, 1540, 7], paper)
    box([-770, 8, 1540, 16], red)
    box([-770, 21, 1540, 4], '#00000034')
    for (let k = -11; k <= 11; k++) volume(p, k * 67, 300, 66, Math.abs(k + 14), 0, 373)
    box([-770, 35, 1540, 220], '#061e28ac')
    if (!closing) {
      burst(p, 0, -349, t - 0.39, 97)
      const b = 0.58 + 0.42 * smooth(t, 0.7, 0.35)

      if (quick) {
        // A pair of eyes in the missing spine foreshadows the reader's choice.
        const blink = 1 - 0.96 * Math.cos(t * 2.75) ** 64

        for (const sign of [-1, 1]) {
          p.layer([sign * 15, -218 - 12 * b, -0.1 * sign, pop(t, 0.26, 0.4)], () => {
            p.g.scale(1, blink)
            p.oval(0, 0, 10, 11, gold)
            p.oval(3 * Math.sin(4 * t), 0, 4, 10.5, black)
            p.dot(-2, -4, 1.7, paper)
          })
        }
      } else {
        p.star(0, -242 + Math.sin(5 * t) * 15, 15 * b, gold, t * 0.13)
        p.star(6, -177, 6 * b, paper)
      }
    } else {
      burst(p, 0, -280, t - 0.58, 193)
      const open = smooth(t, 0.965, 0.235)

      if (open)
        box([-46 - 700 * open, -365 - 730 * open, 92 + 1400 * open, 365 + 1300 * open], red, 7)
    }
  })
}
