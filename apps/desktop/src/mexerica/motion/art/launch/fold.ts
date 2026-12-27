import { PI, sin, cos, tau, cream, leaf, lime, butter, at, smooth, out, pop, lines } from './paint'

import type { Frame } from './paint'

export function unfold(
  f: Frame,
  [x, y]: [number, number],
  w: number,
  rotation: number,
  progress: number,
) {
  const { g, layer, box, line, paper } = f

  const strip = (k: number, left: number, width: number, light: [string, string], angle = 0) => {
    g.save()
    g.translate(left, -330)
    g.transform(1, angle, 0, 1, 0, 0)
    g.drawImage(paper, k * 408, 0, 408, 1584, 0, 0, width + 0.48, 660)
    const gradient = g.createLinearGradient(0, 0, Math.max(1, width), 0)

    gradient.addColorStop(0, light[0])
    gradient.addColorStop(1, light[1])
    box([0, 0, width + 0.5, 660], gradient)
    g.restore()
  }

  const size = w / 510
  const theta = (1 - progress) * PI * 0.478

  layer([x, y, rotation, size], () => {
    const proj = 170 * cos(theta),
      height = 170 * sin(theta)

    // Light comes from the upper left. Shadows follow the shoulders of the sheet.
    for (let i = 6; i > 0; i--)
      box(
        [-85 - proj + 9 - i * 1.4, -330 + 14 - i * 1.5, 170 + proj * 2 + i * 2.8, 660 + i * 3],
        '#07180c12',
        i * 2,
      )
    const a = 0.08 + 0.28 * (1 - progress),
      b = 0.035 + 0.09 * (1 - progress)

    strip(1, -85, 170, ['#ffffff07', `rgba(47,22,8,${String(b)})`])
    strip(
      2,
      85,
      proj,
      [`rgba(255,255,255,${String(b)})`, `rgba(39,24,10,${String(a)})`],
      (-height * 0.097) / proj,
    )
    layer([-85, -height * 0.097, 0, 1], () =>
      strip(0, -proj, proj, ['#ffffff1f', `rgba(55,27,13,${String(a)})`], (height * 0.097) / proj),
    )
    for (const seam of [-85, 85]) line([seam, -330, seam, 330], '#fff7e550', 1.4)
  })
}
export function revealMap(f: Frame, t: number) {
  const { layer, box, type, img, bloom, sprout, fruit, bg, L, H, text } = f

  const [first, second] = lines(text('mapa'))
  const local = t - 11.5

  bg(leaf)
  const open = smooth(t, 11.52, 0.78)
  const z = out(t, 11.46, 0.52)
  const sc = L ? 349 : 408
  const x = L ? 637 : 270,
    y = L ? 269 : 530

  // Fruit and leaves echo the map's legend beyond the paper.
  for (let i = 0; i < 18; i++) {
    const a = (tau * i) / 18 + t * 0.042
    const dx = (L ? 315 : 317) * cos(a),
      dy = (L ? 313 : 442) * sin(a)

    if (!L && sin((tau * i) / 18 + 0.59) < -0.65) continue
    layer([x + dx, y + dy, a + PI / 2, pop(local, 0.02 * i, 0.6)], () => {
      if (i % 3 === 0) fruit(0, 0, 58, 0.2)
      else if (i % 3 === 1) sprout(0, 0, 1.45, a, '#679944')
      else bloom([0, 0], 48, i % 2 ? butter : cream, sin(a))
    })
  }
  if (!L) {
    const show = out(t, 11.54, 0.42)

    layer(
      [270, 126 + 29 * (1 - show), 0, 1],
      () => {
        type(first, [0, -31], [54, cream, 980], [461])
        type(second, [0, 34], [73, lime, 900], [442, 'center', 'F', -0.024])
      },
      show,
    )
  }
  if (L) {
    box([0, 0, 384, H], leaf)
    img('escuro', 102, 58, 142)
    const step = out(t, 11.68, 0.5)

    layer(
      [182, 241 + 34 * (1 - step), 0, 1],
      () => {
        type(first, [0, -28], [50, cream, 980], [303])
        type(second, [0, 39], [68, lime, 900], [320, 'center', 'F', -0.023])
      },
      step,
    )
    img('designer-comemorar', 166, 420, 165)
  }

  unfold(
    f,
    [x, y + 95 * (1 - z)],
    sc * (0.72 + 0.28 * z + 0.055 * at(local, 1, 3)),
    0.135 * (1 - open) - 0.045 + 0.026 * sin(local * 1.6),
    open,
  )
}
