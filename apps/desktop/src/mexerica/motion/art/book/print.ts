import { paint, tau, pop, smooth } from '../launch/paint'
import type { Brand } from '../../book'

export function printFrame(
  c: CanvasRenderingContext2D,
  images: ReadonlyMap<string, HTMLImageElement>,
  brand: Brand,
) {
  const p = paint(c, images)
  const { layer, path, oval, dot, g } = p
  const { papel: paper, tinta: ink, destaque: red } = brand
  const gold = '#ffbf39',
    mint = '#63c4ac',
    black = '#0e1921'
  const serif: 'N' | 'F' = brand.fonte === 'serifa' ? 'F' : 'N'

  function star(x: number, y: number, r: number, color: string, angle = 0) {
    layer([x, y, angle, r / 20], () => path('M0-24 Q2-3 19 0Q2 2 0 24Q-2 3-19 0Q-2-2 0-24', color))
  }
  function flower(x: number, y: number, r: number, color: string, angle = 0) {
    layer([x, y, angle, r / 21], () => {
      for (let i = 0; i < 9; i++) {
        g.rotate(tau / 9)
        oval(0, 12, 4.1, 10, color)
      }
      dot(0, 0, 6.5, black)
      dot(-1, -1, 4.8, gold)
    })
  }
  function cat(x: number, y: number, r: number, t: number, rot = 0) {
    const blink = 1 - 0.96 * Math.cos(2.85 * t + 0.32) ** 150
    const look = 4.5 * Math.sin(t * 3.9)

    layer([x, y, rot, r], () => {
      path(
        'M-74 -4 L-69 -69 Q-65 -77 -32 -45 Q-4 -52 23 -47 Q62 -77 65 -66 L73 -6 Q88 55 -2 57 Q-84 54 -74 -4',
        black,
      )
      path('M-62 -56 L-46 -40 L-62 -31Z M56 -56 L55 -33 L42 -43Z', '#ffffff36')
      for (const sign of [-1, 1]) {
        layer([sign * 32, 2, -sign * 0.12, 1], () => {
          g.scale(1, blink)
          oval(0, 0, 18, 15, gold)
          oval(look, -0.5, 8.5, 14.9, black)
          dot(look - 4, -6, 2.8, paper)
        })
        for (let i = 0; i < 3; i++)
          p.line([sign * 34, 24 + i * 4, sign * 95, 11 + i * 15], black, 2.5)
      }
      path('M-6 16Q0 12 6 16L0 22Z', '#ffa897')
      path('M-10 26 Q-5 31 0 23 Q5 31 10 26', null, paper, 1.6)
    })
  }
  function garden(x: number, y: number, r: number, t: number, sign: number) {
    layer([x, y, Math.sin(t * 3) * 0.05, r], () => {
      g.scale(sign, 1)
      path('M0 0 Q46 -139 -29 -187', null, black, 4)
      for (let i = 0; i < 7; i++) {
        const k = i % 2 ? 1 : -1

        layer(
          [
            14 - (i - 2) ** 2 * 1.2,
            -12 - i * 25,
            k * 0.78 + Math.sin(t * 3 + i) * 0.09,
            1 - i * 0.047,
          ],
          () => {
            path('M0 0 Q-34 -34 0 -77 Q26 -26 0 0', i % 3 ? ink : mint)
            path('M0 0Q-3 -23 0 -56', null, '#ffffff55', 1.2)
          },
        )
      }
      flower(-29, -187, 31, paper, t * 0.3)
    })
  }

  return {
    ...p,
    star,
    flower,
    cat,
    garden,
    serif,
    ink,
    paper,
    gold,
    red,
    mint,
    black,
    brand,
  } as const
}
export type Print = ReturnType<typeof printFrame>

// Stable paper fibres. A backward seek paints the exact same dots.
let stock: HTMLCanvasElement | undefined

export function texture(g: CanvasRenderingContext2D) {
  if (!stock) {
    stock = document.createElement('canvas')
    stock.width = 348
    stock.height = 348
    const c = stock.getContext('2d')!
    let n = 15
    const random = () => {
      n = (n * 16807) % 2147483647

      return n / 2147483647
    }
    const a = c.createImageData(348, 348)

    for (let i = 0; i < a.data.length; i += 4) {
      const v = random() < 0.5 ? 0 : 255

      a.data.fill(v, i, i + 3)
      a.data[i + 3] = random() ** 3 * 23
    }
    c.putImageData(a, 0, 0)
    for (let i = 0; i < 300; i++) {
      c.fillStyle = i % 2 ? '#00000010' : '#fff8e21a'
      c.fillRect(random() * 348, random() * 348, 1 + random() * 4, random() * 1.8)
    }
  }
  g.save()
  g.scale(0.67, 0.67)
  const pattern = g.createPattern(stock, 'repeat')

  if (pattern) {
    g.fillStyle = pattern
    g.fillRect(0, 0, 1600, 1600)
  }
  g.restore()
}
export function burst(p: Print, x: number, y: number, t: number, size: number) {
  for (let i = 0; i < 9; i++) {
    const a = (tau * (i + 0.19)) / 9
    const r = size * (0.7 + 0.3 * Math.sin(i * 5)) * pop(t, 0.02, 0.43)

    p.star(
      x + r * Math.cos(a),
      y + r * Math.sin(a),
      (8 + (i % 3) * 6) * smooth(t, 0, 0.14) * (1 - smooth(t, 0.17, 0.41)),
      i % 2 ? p.gold : p.paper,
      a * 0.14,
    )
  }
}
