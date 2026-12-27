import {
  cream,
  gradient,
  ink,
  layer,
  oval,
  path,
  sans,
  serif,
  spark,
  stamp,
  textureSeed,
  turn,
} from './paint'

import type { Context } from './paint'

const { cos, sin } = Math

function leaf(c: Context) {
  const next = textureSeed()

  c.translate(182, 93)
  c.clip(
    path(
      c,
      'M-180 13 Q-103 -152 179 -14 Q-25 151 -180 13',
      gradient(c, [0, -65], [0, 72], '#7aab14', '#257320', '#01482a'),
    ),
  )
  path(c, 'M-176 14 Q-20 -31 183 -14 V90 H-180Z', '#002e2855')
  path(c, 'M-176 14 Q-20 -31 173 -14', null, '#d4eb5980', 3)
  for (let j = 0; j < 110; j++) {
    const x = -176 + j * 3.3
    const y = 14 - (50 * j) / 110 + 23 * (j / 110) ** 2

    for (const sign of [-1, 1]) {
      c.beginPath()
      c.moveTo(x, y)
      c.quadraticCurveTo(x + 21, y + 40 * sign, x + 80, y + 74 * sign)
      c.strokeStyle = next() > 0.5 ? '#ffef740f' : '#03251014'
      c.lineWidth = 2
      c.stroke()
    }
  }
}

function slice(c: Context) {
  const next = textureSeed()
  const flecks = ['#ffec6540', '#fff7c448', '#ff52085c', '#ff470658']

  c.translate(274, 272)
  oval(
    c,
    [0, 6],
    [265, 265],
    gradient(c, [-204, -206], [120, 240], '#fa8023', '#e84606', '#b72700'),
  )
  oval(c, [0, 0], [265, 265], '#ff8f00')
  oval(c, [0, 0], [254, 254], '#ffe5a2')
  oval(c, [0, 0], [249, 249], '#fff1b9')
  for (let j = 0; j < 11; j++) {
    c.rotate(turn / 11)
    c.save()
    c.clip(
      path(
        c,
        'M18 0 Q18 -7 38 -10 L211 -60 Q233 -66 236 -44 Q245 1 236 41 Q231 66 210 60 L34 10 Q18 7 18 0',
        gradient(c, [19, 0], [240, 16], '#ffbc03', j % 3 === 0 ? '#ff8b0e' : '#ff7401', '#ffb128'),
      ),
    )
    for (let a = 0; a < 275; a++) {
      const x = 25 + 215 * Math.sqrt(next())
      const y = (next() - 0.5) * 0.57 * x

      c.save()
      c.translate(x, y)
      c.rotate(y / x + 0.4 * (next() - 0.5))
      oval(c, [0, 0], [6 + 19 * next(), 0.5 + 4.5 * next()], flecks[a % 4])
      if (a % 7 === 0) oval(c, [0, -3], [4 + 6 * next(), 1.8], '#ffffd89e')
      c.restore()
    }
    c.restore()
  }
  for (let i = 0; i < 1800; i++) {
    const angle = next() * turn
    const k = next() * 16 + 246

    oval(
      c,
      [k * cos(angle), k * sin(angle)],
      [next() * 2.5, next() * 2.5],
      i % 2 ? '#ff760548' : '#ffe39270',
    )
  }
  oval(c, [0, 0], [19, 18], '#ffe693')
}

function label(c: Context) {
  c.save()
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = `800 20px ${sans}`
  c.fillStyle = ink
  c.fillText('T A N G E R I N A', 0, -236, 260)
  c.font = `900 166px ${serif}`
  c.letterSpacing = '-13px'
  for (const [i, word] of ['GO', 'MO'].entries()) {
    const y = -146 + 117 * i

    c.fillStyle = '#ffa91a'
    c.fillText(word, -5, y + 6, 286)
    c.fillStyle = ink
    c.fillText(word, -5, y, 286)
  }
  c.font = `800 19px ${sans}`
  c.fillStyle = cream
  c.letterSpacing = '1.5px'
  c.fillText('COM GÁS   •   350 ml', 0, 279, 257)
  c.translate(0, 157)
  c.rotate(-0.075)
  for (let j = 0; j < 18; j++) {
    c.rotate(turn / 18)
    oval(c, [0, -74], [12, 22], cream)
  }
  oval(c, [0, 0], [79, 79], cream)
  oval(c, [0, 0], [63, 63], '#ffb600', ['#fa4713', 3])
  oval(c, [-17, -9], [6, 15], ink)
  oval(c, [17, -9], [6, 15], ink)
  path(c, 'M-34 11 Q-6 51 34 11', null, ink, 6)
  c.restore()
}

function can(c: Context) {
  const next = textureSeed()
  const metal = gradient(
    c,
    [-150, 0],
    [150, 0],
    '#735d47',
    '#ffefd1',
    '#fffef4',
    '#a9957d',
    '#fff8e8',
    '#ccc3ae',
    '#867363',
    '#685843',
    '#eee6cd',
  )
  const body =
    'M-141 -330 Q-144 -308 -157 -296 Q-168 -282 -168 -264 V268 Q-169 284 -154 302 L-141 337 H141 L154 302 Q169 284 168 268 V-264 Q168 -282 157 -296 Q144 -308 141 -330Z'

  c.translate(175, 355)
  c.save()
  c.clip(path(c, body, '#fff5c9'))
  path(c, 'M-180 41 Q-31 -61 191 19 V355 H-180Z', '#ff5915')
  for (let i = 0; i < 5; i++)
    path(
      c,
      `M-177 ${String(64 + i * 11)} Q-31 ${String(-45 + i * 9)} 191 ${String(42 + i * 9)}`,
      null,
      '#ffe990',
      4,
    )
  label(c)
  path(
    c,
    body,
    gradient(
      c,
      [-169, 0],
      [169, 0],
      '#482f1559',
      '#fff6c910',
      '#fffef269',
      '#ffffeb10',
      '#fff0',
      '#9f550d0c',
      '#82480e3e',
      '#3918086b',
      '#ffe7a312',
    ),
  )
  path(
    c,
    body,
    gradient(c, [0, -330], [0, -268], '#483a279e', '#ffeecd38', '#fff6db99', '#ffd69c37', '#fff0'),
  )
  path(c, body, gradient(c, [0, 265], [0, 331], '#fff0', '#280f0026', '#ffb24e39', '#3f170378'))
  for (let i = 0; i < 365; i++) {
    const x = 163 * sin((next() - 0.5) * Math.PI)
    const y = 608 * next() - 304
    const k = 1 + 6 * next() ** 5

    if (Math.abs(x) < 138 && y < -15 && y > -235 && k > 2) continue
    oval(c, [x, y + 1], [k, k * 1.22], '#59250c31', ['#fff5', 0.9])
    oval(c, [x + 0.15 * k, y + 0.53 * k], [0.68 * k, 0.37 * k], '#fff8')
    oval(c, [x - 0.33 * k, y - 0.51 * k], [0.28 * k, 0.22 * k], 'white')
  }
  c.restore()
  for (const y of [-343, 328]) {
    c.beginPath()
    c.roundRect(-145, y, 290, 17, 7)
    c.fillStyle = metal
    c.fill()
    c.fillStyle = '#fffff0ba'
    c.fillRect(-141, y + 2, 282, 2)
    c.fillStyle = '#3d281980'
    c.fillRect(-141, y + 14, 282, 2)
  }
}

function makeCitrus() {
  return {
    leaves: layer(364, 176, leaf),
    fruit: layer(548, 548, slice),
    drink: layer(350, 710, can),
  }
}

let art: ReturnType<typeof makeCitrus> | undefined

export function citrus(
  c: Context,
  frame: { time: number; scene: number; entry: number; alternate: boolean; accent: string },
) {
  const { time: t, scene, entry, alternate, accent } = frame

  art ??= makeCitrus()
  const { leaves, fruit, drink } = art
  const wobble = sin(2 * t)
  const wind = cos(3 * t)
  const r = 0.13 * wobble

  if (alternate && scene === 0) {
    stamp(c, leaves, [420, 435], -0.74 + r, 0.91)
    stamp(c, leaves, [77, 842], -0.71 + r, 1.22)
    stamp(
      c,
      fruit,
      [245 + 15 * wobble, 602 + 5 * wind],
      1.6 * entry + t * 0.42,
      0.72 + 0.266 * entry,
    )
    stamp(c, leaves, [495, 791], 0.59 - r, 1.03)
    spark(c, [85, 422], 39, cream)
    spark(c, [441, 679], 27, cream)

    return
  }
  const direction = (scene === 1 ? 1 : -1) * (alternate ? -1 : 1)
  const x = 270 + 6 * wobble
  const y = 592 + (1 - entry) * 84 + wobble * 10

  if (scene === 2) oval(c, [270, 839], [147 + wobble * 7, 15], '#0917041a')
  stamp(c, leaves, [x - 200 * direction, y - 127], 0.71 * direction + r, 0.88)
  stamp(
    c,
    fruit,
    [x + 190 * direction, y - 95 + wind * 12],
    -direction * (t * 0.43 + entry),
    scene === 1 ? 0.62 : 0.54,
  )
  stamp(c, leaves, [x + 196 * direction, y + 128], -direction * 0.63 + r, 0.87)
  stamp(c, fruit, [x - 198 * direction, y + 121 + wind * 11], direction * (t * 0.68 + entry), 0.46)
  c.save()
  c.shadowColor = '#4d150742'
  c.shadowOffsetX = 8
  c.shadowOffsetY = 15
  c.shadowBlur = 12
  stamp(
    c,
    drink,
    [x, y],
    direction * ((scene === 2 ? 0.105 : 0.26) + 0.057 * wobble + 0.5 * (1 - entry)),
    0.595 + 0.047 * entry + 0.01 * wind,
  )
  c.restore()
  stamp(c, leaves, [x - 189 * direction, y + 184], direction * 0.44 + r, 0.63)
  spark(c, [x + 177 * direction, y + 51], 32 + 5 * wobble, accent)
  spark(c, [x - 163 * direction, y - 230], 24 + 4 * wind, accent)
  spark(c, [x - 189 * direction, y - 190], 12 + 3 * wobble, accent)
}
