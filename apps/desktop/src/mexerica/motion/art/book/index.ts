import { lines, out, pop, smooth } from '../launch/paint'
import { jacket, openBook, seal } from './covers'
import { printFrame, texture } from './print'
import { shelf } from './shelf'
import type { Insert } from './covers'
import type { Print } from './print'
import type { Production } from '../../production'

function title(
  p: Print,
  copy: string,
  x: number,
  y: number,
  width: number,
  color: string,
  t: number,
  size: number,
  split = 0.5,
  reply = false,
) {
  const words = copy.length > 11 && copy.includes(' ') ? lines(copy, split) : [copy]

  for (const [i, s] of words.entries()) {
    const answer = reply && i === 1
    const enter = answer ? pop(t, 1.32, 0.43) : out(t, i * 0.069, 0.42)

    if (answer && !enter) continue

    p.layer(
      [
        x,
        y + (i - (words.length - 1) / 2) * size * 0.96 + 38 * (1 - enter),
        0,
        answer ? enter : 0.92 + 0.08 * enter,
      ],
      () => {
        p.type(s, [0, 0], [size, color, 750], [width, 'center', p.serif, -0.021])
      },
      0.16 + 0.84 * enter,
    )
  }
}
export function paintBook(
  canvas: HTMLCanvasElement,
  plan: Production,
  i: number,
  time: number,
  images: Map<string, HTMLImageElement>,
  media?: Insert,
) {
  const g = canvas.getContext('2d')

  if (!g || !plan.marca) throw new Error('Missing brand')
  const p = printFrame(g, images, plan.marca)
  const wide = canvas.width > canvas.height
  const w = wide ? 960 : 540,
    h = wide ? 540 : 960
  const { layer, box, ink, red, paper, mint, gold } = p
  const scene = plan.cenas[i]
  const t = ((time - scene.inicio) / (scene.fim - scene.inicio)) * [2.4, 3, 3, 3, 1.2, 2.4][i]
  const copy = scene.texto
  const quick = plan.segundos === 10

  g.save()
  g.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
  g.direction = 'ltr'
  box([-1, -1, w + 2, h + 2], [ink, paper, mint, paper, ink, red][i])
  if (i === 0 || i === 4) {
    const cx = w / 2,
      cy = wide ? 95 : 248
    const push = i === 0 ? smooth(t, quick ? 2.11 : 1.96, quick ? 0.29 : 0.44) : 0
    const hook = quick && i === 0

    layer([cx, wide ? 338 : 616, 0, 1 + push * 1.3], () => {
      g.translate(-cx, wide ? -338 : -616)
      const drift = hook ? (wide ? -102 : -187) * (1 - out(t, 0, 0.76)) : 0

      layer([drift, 0, 0, 1], () => shelf(p, t, i === 4, wide, quick))
      if (copy) {
        const size = hook ? (wide ? 66 : 80) : wide ? 84 : 110

        title(
          p,
          copy,
          cx,
          hook ? (wide ? 87 : 204) : cy,
          wide ? 680 : 457,
          paper,
          t + (i === 0 ? 0.22 : 0),
          size,
        )
      }
      if (i === 0) {
        const radius = hook ? (wide ? 158 : 182) : wide ? 246 : 162
        const underline = hook ? (wide ? 163 : 297) : cy + (wide ? 48 : 80)

        layer([cx, underline, hook ? -0.024 : -0.06, out(t, hook ? 1.12 : 0.39, 0.3)], () => {
          p.path(`M-${radius} 7 Q-10 -14 ${radius} 2 Q-50 -3 -${radius} 12Z`, gold)
        })
        p.star(
          cx + radius + 10,
          hook ? underline - 12 : cy + (wide ? 49 : 63),
          16 * pop(t, hook ? 1.22 : 0.38, 0.39),
          gold,
          t * 0.3,
        )
      }
    })
    if (push > 0) box([(1 - push) * (cx - 13), 0, 26 + (w - 26) * push, h], paper)
  } else if (i < 4) {
    const question = i === 1
    const x = wide ? 700 : w / 2,
      y = wide ? 275 : question ? 623 : 598
    const turn = 1 - (quick ? smooth(t, 2.83, 0.17) : smooth(t, 2.63, 0.37))
    const incoming = out(t, 0, 0.48)
    const punch = quick && i === 2 ? Math.exp(-(((t - 1.58) / 0.36) ** 2)) : 0
    const base = (wide ? 0.85 : 1) * (1 + (wide ? 0.044 : 0.13) * punch)
    const rot = (question ? 0 : i === 2 ? -0.093 : 0.084) + Math.sin(2.1 * t) * 0.031

    layer(
      [
        x,
        y + 53 * (1 - incoming) - 8 * Math.sin(t * 2),
        rot - 0.2 * (1 - incoming),
        base * (0.86 + 0.14 * incoming + 0.03 * t),
      ],
      () => {
        if (question) openBook(p, t, media)
        else {
          const swing = i === 2 ? turn : incoming

          g.scale(0.08 + 0.92 * swing, 1)
          jacket(p, t, i === 3, media, quick)
        }
      },
    )
    title(
      p,
      copy,
      wide ? 248 : 270,
      wide ? 255 : 193,
      wide ? 408 : 448,
      ink,
      t,
      wide ? 75 : 76,
      i === 1 ? 0.46 : quick && i === 2 ? 0.5 : 0.57,
      quick && i === 2,
    )
    if (!wide && i > 1) {
      p.star(51, 498 + 18 * Math.sin(t * 3), 17, red, rot)
      p.star(479, 701 + 18 * Math.sin(t * 3), 13, ink, rot)
    }
    if (wide) {
      p.star(251, 105, 21 * pop(t, 0.03, 0.45), red, t * 0.22)
      p.line([193, 413, 303, 413], ink, 3)
    }
  } else {
    const logo = images.get('logo')

    layer([w / 2, wide ? 141 : 314, 0, pop(t, 0, 0.42) * (wide ? 0.81 : 1.05)], () => {
      if (logo) {
        const scale = Math.min(240 / logo.naturalWidth, 125 / logo.naturalHeight)
        const W = logo.naturalWidth * scale,
          H = logo.naturalHeight * scale

        g.drawImage(logo, -W / 2, -H / 2, W, H)
      } else seal(p, t, quick)
    })
    const name = plan.marca.nome

    title(p, name, w / 2, wide ? 272 : 470, wide ? 785 : 464, paper, t + 0.04, wide ? 117 : 88)
    const y = wide ? 398 : 655

    const invite = quick ? pop(t, 1.08, 0.33) : pop(t, 0.23, 0.29)
    const stamp = quick ? Math.exp(-(((t - 2.06) / 0.086) ** 2)) : 0

    layer([w / 2, y, quick ? -0.045 : 0, invite * (1 + 0.07 * stamp)], () => {
      if (quick) {
        const r = wide ? 263 : 213

        box([-r, -43, r * 2, 86], ink, 7)
        const mark = out(t, 1.9, 0.22)

        if (mark) p.line([r - 122, 31, r - 122 + mark * 93, 31], gold, 4)
      } else p.line([-70, -48, 70, -48], gold, 3)
      p.type(
        copy,
        [0, 0],
        [wide ? 44 : 42, paper, 900],
        [quick ? (wide ? 481 : 384) : wide ? 650 : 433, 'center', 'N', -0.025],
      )
    })
    for (const s of [-1, 1]) {
      const k = out(t, 0.07, 0.56)

      p.garden(s < 0 ? 21 : w - 21, h + 54, (wide ? 0.86 : 1.32) * k, t, -s)
      p.flower(w / 2 + s * (wide ? 395 : 208), wide ? 111 : 148, 35 * k, gold, t * s * 0.36)
      p.star(
        w / 2 + s * (wide ? 314 : 138),
        (wide ? 104 : 224) + Math.sin(2 * t + s) * 9,
        13,
        paper,
      )
    }
  }
  texture(g)
  g.restore()
}
