import { at, smooth, pop, tau } from '../launch/paint'
import { burst } from './print'
import type { Print } from './print'

export type Insert = HTMLImageElement | HTMLVideoElement

export function photo(p: Print, source: Insert, w: number, h: number, t: number) {
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight
  const scale = Math.max(w / width, h / height) * (1 + 0.035 * t)

  p.g.save()
  p.g.beginPath()
  p.g.roundRect(-w / 2, -h / 2, w, h, 4)
  p.g.clip()
  p.g.drawImage(source, (-scale * width) / 2, (-scale * height) / 2, scale * width, scale * height)
  p.g.restore()
}
export function openBook(p: Print, t: number, source?: Insert) {
  const { paper, ink, red, gold, black, path, layer, g, line } = p
  const emerge = pop(t, 0.39, 0.57)

  p.oval(0, 136, 190, 18, '#102f3526')
  if (source) {
    p.box([-156, -200, 312, 376], ink, 6)
    photo(p, source, 292, 350, t)

    return
  }
  p.cat(0, 72 - 179 * emerge, 1.35, t, 0.06 * Math.sin(t * 3))
  for (const sign of [-1, 1]) {
    layer([0, 0, 0, 1], () => {
      g.scale(sign, 1)
      const fan = 0.83 + 0.17 * pop(t, 0.02, 0.41)

      g.scale(fan, 1)
      path('M0-47 Q80-89 220-51 L218 141 Q115 111 0 157Z', ink)
      path('M0-37 Q100 -99 205 -80 L203 117 Q88 101 0 147Z', '#ecaf68', black, 2)
      for (let i = 0; i < 4; i++)
        layer([0, 6 - i * 6, -0.012 * i, 1], () => {
          path(
            'M0-26 Q80 -105 190 -97 L190 99 Q100 87 0 147Z',
            i % 2 ? paper : '#f6d698',
            black,
            1.45,
          )
        })
      for (let i = 0; i < 6; i++)
        layer([0, 22 * i, 0, 1], () => path('M25-23 Q80-62 153-63', null, '#95684088', 3))
    })
  }
  for (let i = 0; i < 3; i++) {
    const turn = smooth(t, i * 0.11, 0.64)

    if (turn > 0 && turn < 1)
      layer([0, 0, 0, 1], () => {
        g.scale(Math.cos(turn * Math.PI), 1)
        path('M0-37 Q60-156 195-134L191 79Q80 51 0 145Z', paper, black, 1.9)
      })
  }
  line([0, -39, 0, 142], ink, 2)
  p.path('M122 -114 q22 -5 34 -2 v226l-17 -22 -17 28Z', red)
  p.star(139, -62, 9, gold)
  p.oval(0, 146, 27, 14, ink)
  burst(p, 0, -114, t - 0.48, 155)
  for (const sign of [-1, 1])
    p.star(sign * 138, -162 - 12 * Math.sin(4 * t + sign), 11 + 4 * sign, red)
}
function night(p: Print, t: number) {
  const { gold, paper, ink, layer, path, box, mint } = p
  const moonY = 1 - smooth(t, 0, 1.85)

  p.dot(19, -85 + moonY * 118, 86, gold)
  p.dot(62, -117 + moonY * 118, 70, ink)
  const sky = ['#33666c', '#244a4f', '#182f3b']

  for (let k = 0; k < 3; k++)
    layer([-Math.sin(t * 1.64) * (6 + k * 3), 0, 0, 1], () => {
      for (let i = -3; i < 4; i++) {
        const x = i * 65 + k * 13,
          y = 5 + 54 * k + 33 * Math.cos(i * 45 + k * 4)

        box([x, y, 64, 206], sky[k])
        path(`M${x} ${y}l32 -42 32 42Z`, sky[k])
        box([x + 8, y - 28, 7, 30], sky[k])
        for (let l = 0; l < 6; l++)
          if ((l + i + k) % 3 === 0)
            box(
              [x + 8 + (l % 3) * 19, y + 12 + Math.floor(l / 3) * 29, 9, 16],
              k === 1 ? mint : gold,
              1,
            )
      }
    })
  for (let i = 0; i < 13; i++) {
    const x = 143 * Math.sin(i * 11.2),
      y = -180 + (i % 5) * 29

    p.star(x, y, 4 + 3 * Math.sin(t * 4 + i), paper)
  }
}
function bloom(p: Print, t: number) {
  const { layer, garden, flower, ink, paper, mint, gold } = p

  p.dot(0, -37, 127, gold)
  for (let i = 0; i < 28; i++)
    layer([0, -37, (tau * i) / 28 + t * 0.09, 1], () => p.line([0, -137, 0, -200], paper, 2))
  for (const k of [-1, 1]) {
    garden(k * 103, 185, 1.21 * pop(t, 0.08, 0.66), t, k)
    for (let i = 0; i < 3; i++)
      flower(
        k * (128 - i * 27),
        -39 - 63 * i,
        (28 + i * 3) * pop(t, 0.15 + i * 0.125, 0.43),
        [paper, mint, ink][i],
        t * (2 - i) * 0.26,
      )
  }
}
export function jacket(p: Print, t: number, day: boolean, source?: Insert, quick = false) {
  const { g, box, layer, ink, red, paper, black, gold } = p
  const bg = day ? red : ink

  box([-171, -226, 342, 468], '#07172655', 8)
  box([-178, -238, 346, 468], black, 6)
  box([-171, -236, 333, 457], paper, 8)
  for (let j = 0; j < 5; j++) box([161 - j * 2, -224, 1, 437], '#dcad6f')
  box([-179, -242, 335, 461], bg, [10, 5, 5, 10])
  g.save()
  g.beginPath()
  g.rect(-155, -231, 300, 438)
  g.clip()
  if (source) layer([-4, -11, 0, 1], () => photo(p, source, 308, 448, t))
  else {
    if (day) bloom(p, t)
    else night(p, t)
    const reveal = quick && !day
    const leap = reveal ? 272 * (1 - pop(t, 1.29, 0.58)) : 27 * (1 - pop(t, 0.15, 0.65))
    const meow = reveal ? Math.exp(-(((t - 2.65) / 0.175) ** 2)) : 0

    layer([0, 53 + leap - meow * 12, -0.12 * meow, day ? 0.96 : 1 + 0.19 * meow], () => {
      p.path('M-54 132 Q-51 10 5 -25 Q57 4 54 133Z', black)
      p.path('M22 121 C132 146 55 38 115 39 C138 39 145 72 124 75', null, black, 14)
      p.cat(-6, -43 + Math.sin(t * 3) * 3, 1.04, t, (day ? -0.14 : 0.08) + Math.sin(t * 3) * 0.05)
      if (meow > 0.05) {
        p.oval(-6, -12, 7 * meow, 10 * meow, '#ffa897')
        for (const side of [-1, 1]) {
          p.line([79 * side, -71, (79 + meow * 24) * side, -77], paper, 4)
          p.line([77 * side, -83, (77 + meow * 15) * side, -97], gold, 4)
        }
      }
      if (day) p.flower(-49, -91, 23, paper, t * 0.3)
    })
    p.line([-152, 179, 150, 179], gold, 3)
  }
  g.restore()
  box([-157, -226, 301, 430], null, 3, gold, 1.4)
  box([-169, -241, 5, 455], '#00000036', 3)
  box([-177, -239, 4, 453], '#ffffff33', 2)
  layer([90, -241, Math.sin(t * 3) * 0.032, 1], () => {
    const h = 105 * pop(t, 0.2, 0.51)

    p.path(`M0 0h37v${h}l-18 -15 -19 15Z`, gold)
    p.star(18, h * 0.46, 8, black)
  })
}
export function seal(p: Print, t: number, quick = false) {
  const { g, path, gold, paper, ink, layer } = p
  const turn = at(t, 0, 0.4)

  if (quick) {
    const appear = pop(t, 0.45, 0.45)

    p.cat(0, -8 - 81 * appear, 0.88 * appear, t + 0.4, -0.13 + 0.07 * Math.sin(5 * t))
  }

  for (const sign of [-1, 1])
    layer([0, 0, 0, 1], () => {
      g.scale(sign, 1)
      path('M0 47Q42 17 94 25L94 -43Q31-46 0-10Z', ink)
      layer([0, 0, -0.39 * (1 - turn), 1], () => path('M1 38Q29 8 83 11V-55Q24-48 1-9Z', paper))
      path('M0 34Q11-17 57-26L52-78Q12-64 0-18Z', gold)
    })
  if (quick) {
    p.star(94, -92, 21 * pop(t, 0.61, 0.29), paper, t * 0.38)
    p.star(-96, -68, 11 * pop(t, 0.66, 0.29), gold, t * 0.51)
  } else p.star(0, -79, 24 * pop(t, 0.18, 0.4), paper, t * 0.09)
}
