const lagoonBanks = [
  [0, 52, 0.9, 0.74, 0],
  [720, 542, -1.1, -0.86, 1.8],
]

function lagoonShore(u, phase) {
  return (
    80 * Math.exp(-u / 73) -
    13 +
    3 * Math.sin(u / 21 + phase) +
    1.8 * Math.cos(u / 9) -
    Math.max(0, u - 190) ** 2 / 270
  )
}

// Oblique shoals leave the whole central channel clear for the game pieces.
export function paintLagoon(ctx) {
  let seed = 7563
  function sample() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  function wash(x, y, radius, color) {
    const fade = ctx.createRadialGradient(x, y, 0, x, y, radius)
    fade.addColorStop(0, color)
    fade.addColorStop(1, color.slice(0, 7) + '00')
    ctx.fillStyle = fade
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }

  function shape(color, path) {
    ctx.fillStyle = color
    ctx.fill(new Path2D(path))
  }

  function fleck(x, y, w, h, color) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  function spit(x, y, sx, sy, phase) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(sx, sy)
    wash(60, 36, 230, '#26b19196')
    // Vary the spacing between tidal lines, with a broad submerged shelf below the foam.
    function bank(distance, color, chop) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(-40, -120)
      for (let u = -40; u < 320; u += 2) {
        const v = lagoonShore(u, phase) + distance * (0.86 + 0.25 * Math.cos(u / 37 + phase))
        ctx.lineTo(u, v + chop * (sample() - 0.5))
      }
      ctx.lineTo(320, -120)
      ctx.fill()
    }

    bank(36, '#5afad522', 1)
    bank(31, '#d5ffef28', 1)
    bank(22, '#93f0c835', 1)
    bank(11, '#bbffd154', 1.5)
    bank(4, '#daffffa8', 2.8)
    bank(2, '#fffbd1be', 1.8)
    bank(0, '#cf9478', 1)
    bank(-3, '#eab489', 0.5)
    bank(-7, '#ffdca8', 0.5)
    for (let i = 0; i < 355; i++) {
      const u = sample() * 183
      const v = lagoonShore(u, phase)
      if (i % 3) {
        fleck(u, v + 2 + sample() ** 2 * 11, 0.3 + sample() * 2, 0.3 + sample() * 0.74, '#d8fff891')
      } else {
        fleck(u, v - 10 - sample() * 32, 0.4 + sample() * 2, 0.6, '#b6785a49')
      }
    }
    for (let u = 0; u < 186; u += 6 + sample() * 5) {
      const wave = 10 + 4 * Math.sin(u / 11) + 1.4 * sample()
      const v = lagoonShore(u, phase) + wave
      ctx.strokeStyle = '#c6fff889'
      ctx.lineWidth = sample() + 0.35
      ctx.beginPath()
      ctx.moveTo(u, v)
      ctx.quadraticCurveTo(u + 2, v + 1, u + 6, lagoonShore(u + 6, phase) + wave)
      ctx.stroke()
    }
    ctx.restore()
  }

  // Shallow seagrass, seen through the surface at the edges of the channel.
  function meadow(x, y, scale) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(scale, Math.abs(scale))
    for (let i = 0; i < 18; i++) {
      const u = sample() * 64
      const v = sample() * 110
      const stem = 10 + sample() * 26
      ctx.save()
      ctx.translate(u, v)
      ctx.rotate(sample() * 1.3 - 0.25)
      ctx.scale(stem / 28, stem / 28)
      shape(
        '#011f3647',
        'M0 0 Q6 -13 1 -28 Q14 -22 0 0 M2 -6 Q15 -17 23 -14 Q18 -7 2 -6 M2 -3 Q-9 -7 -9 -16 Q1 -11 2 -3',
      )
      shape('#5acba93b', 'M5 -8 Q13 -16 22 -14 Q15 -14 5 -8 M3 -25 Q8 -20 4 -11 Q6 -17 3 -25')
      ctx.restore()
    }
    ctx.restore()
  }

  // Mangrove crowns follow the sand margin. The light comes from upper right.
  function mangrove(x, y, r) {
    fleck(x - r * 0.4, y + r * 0.68, r * 1.07, r * 0.7, '#0b2b3c61')
    fleck(x, y, r, r * 0.82, '#103938')
    for (let i = 0; i < 55; i++) {
      const a = sample() * Math.PI * 2
      const d = sample() ** 0.5 * r
      const u = d * Math.cos(a)
      const v = d * Math.sin(a) * 0.76
      const radius = r * (0.11 + sample() * 0.19)
      const leaf = u - v + sample() * r * 0.5
      const color = leaf > r * 0.89 ? '#72a659' : leaf > r * 0.36 ? '#387553' : '#175451'
      fleck(x + u, y + v, radius, radius * 0.8, color)
      fleck(x + u + radius * 0.5, y + v - radius * 0.45, radius * 0.5, radius * 0.28, '#d5e1754d')
    }
  }

  ctx.save()
  const depth = ctx.createLinearGradient(445, 34, 310, 538)
  depth.addColorStop(0, '#267985')
  depth.addColorStop(0.57, '#0a445c')
  depth.addColorStop(1, '#072b49')
  ctx.fillStyle = depth
  ctx.fillRect(0, 0, 720, 540)
  wash(600, 14, 196, '#feaa78ac')
  wash(582, 39, 107, '#ffc88756')
  wash(730, 337, 260, '#119b9270')
  wash(40, 199, 320, '#00b59a77')
  // Long drowned sand ridges lean with the channel.
  shape(
    '#84f6bf0f',
    'M-20 386 Q143 367 183 238 C215 167 307 85 492 31 Q195 72 146 188 Q110 288 -20 229Z',
  )
  shape('#65ead716', 'M752 91 C610 221 538 251 515 381 Q490 508 229 565 H760Z')
  shape('#06183732', 'M-20 337 C94 407 208 398 329 259 Q180 467 -20 462Z')
  shape(
    '#18244127',
    'M760 245 Q610 224 558 340 C523 424 580 418 399 528 C557 475 572 420 584 367 Q612 285 760 245',
  )
  shape(
    '#76ffdc0b',
    'M-14 292 Q70 284 188 114 Q101 289 -14 320 M-14 343 Q52 343 113 267 Q66 338 -14 358',
  )
  shape('#3c9eb31e', 'M740 291 Q603 312 589 389 Q561 476 437 531 Q584 493 616 406 Q641 327 740 331')
  shape('#011e3d66', 'M-10 370 Q22 436 95 465 Q166 490 250 559 H-10Z')
  shape('#011e3d70', 'M-10 396 Q15 460 63 481 Q113 495 176 560 H-10Z')
  meadow(-18, 393, 0.96)
  meadow(85, 506, 0.85)
  meadow(734, 260, -0.7)
  for (let i = 0; i < 635; i++) {
    const u = sample() * 720
    const v = sample() * 486 + 54
    const w = (1 + sample() ** 2 * 15) * (0.75 + v / 800)
    const light = i % 3 === 0
    const a = sample() * 2
    ctx.fillStyle = light ? '#93fdf525' : '#051f3f21'
    ctx.beginPath()
    ctx.moveTo(u - w, v)
    ctx.quadraticCurveTo(u, v - a * 1.5, u + w, v)
    ctx.quadraticCurveTo(u + w * 0.4, v + a, u - w, v)
    ctx.fill()
  }
  for (let i = 0; i < 130; i++) {
    const v = sample() ** 2 * 147
    const u = 585 - v * 0.32 + (sample() - sample()) * (100 + v * 0.24)
    ctx.globalAlpha = (1 - v / 147) * sample() * 0.55
    fleck(u, v + 54, 2 + sample() * 17, 0.45 + sample(), '#ffe5a9')
  }
  ctx.globalAlpha = 1
  for (const bank of lagoonBanks) spit(...bank)
  shape('#e1ae95', 'M0 93 Q16 75 43 64 Q28 60 20 62 L0 54Z')
  shape('#fff0c8', 'M0 89 Q16 75 43 64 Q15 68 0 86Z')
  shape('#d69e81', 'M720 500 Q685 533 617 540 H720Z')
  shape('#fff2cc', 'M720 506 Q696 529 617 540 Q679 538 720 518Z')
  // Late light on salt piles at the waterline.
  shape('#bd8977', 'M659 540 L688 521 L712 531 L720 540Z')
  shape('#fff3d4', 'M662 539 L688 521 L680 535Z')
  shape('#edc1a4', 'M680 535 L688 521 L707 532Z')
  shape('#fff4de', 'M685 540 L712 514 L707 540Z')
  shape('#f4cbaf', 'M707 540 L712 514 L720 527 L720 540Z')
  shape('#fffdf2', 'M704 524 L712 514 L716 521 L711 519Z')
  mangrove(8, 55, 12)
  mangrove(21, 60, 5)
  mangrove(39, 56, 3)
  ctx.translate(0, 540)
  ctx.scale(0.77, 0.74)
  ctx.translate(0, -540)
  shape('#62cda034', 'M0 452 Q20 484 58 492 C86 502 60 519 152 540 H0Z')
  shape('#96d9b64d', 'M0 467 Q17 490 52 496 C76 501 57 525 126 540 H0Z')
  shape('#d6b38b', 'M0 479 Q23 498 50 501 C67 504 50 526 112 540 H0Z')
  shape('#ffe3bb', 'M0 492 Q29 497 48 505 C59 510 57 530 104 540 H0Z')
  mangrove(9, 498, 16)
  mangrove(36, 516, 14)
  mangrove(10, 536, 24)
  mangrove(61, 540, 10)
  mangrove(82, 539, 3)
  mangrove(34, 539, 15)
  ctx.restore()
}

// Each streak travels with the simulated force. Fade before a wrap so a new crest never pops.
export function tide(ctx, t, gravity) {
  ctx.save()
  ctx.lineCap = 'round'
  ctx.strokeStyle = '#e7fff3'
  ctx.lineWidth = 1.45
  for (const [x, y, sx, sy, phase] of lagoonBanks) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(sx, sy)
    for (let u = 0; u < 190; u += 12) {
      const swell = Math.sin(t * 1.73 + u / 32 + phase)
      const offset = 9 + 5 * swell + 3 * Math.cos(u / 13)
      ctx.globalAlpha = 0.28 - 0.13 * swell
      ctx.beginPath()
      ctx.moveTo(u, lagoonShore(u, phase) + offset)
      ctx.lineTo(u + 9, lagoonShore(u + 9, phase) + offset)
      ctx.stroke()
    }
    ctx.restore()
  }
  ctx.strokeStyle = '#b5fff3'
  for (let i = 0; i < 42; i++) {
    const phase = i * 2.4
    const drift = Math.sin(phase + t * 1.45)
    const x = 42 + ((i * 157 + i * i * 41) % 631) + drift * 4
    // Vary individual eddies around the 34 px/s per unit of gravity in the simulation.
    const cycle = i * 0.381966 + (t * gravity * (30 + (i % 5) * 2)) / 471
    const f = cycle - Math.floor(cycle)
    const y = 61 + f * 471
    const tail = gravity ? Math.sign(gravity) * (10 + (i % 7) * 3) : 0
    ctx.globalAlpha = Math.sin(f * Math.PI) ** 2 * (0.2 + 0.07 * drift)
    ctx.lineWidth = 1.2 + (i % 3) * 0.38
    ctx.beginPath()
    ctx.moveTo(x, y)
    const bend = tail ? 1.4 * drift : -1
    ctx.quadraticCurveTo(x + bend, y - tail * 0.34, x + (tail ? 3 * drift : 10), y - tail)
    ctx.stroke()
    if (tail && i % 3 === 0) {
      ctx.beginPath()
      ctx.moveTo(x + 3, y - tail * 0.37)
      ctx.lineTo(x + 3 + drift, y - tail * 0.66)
      ctx.stroke()
    }
  }
  ctx.strokeStyle = '#ffeeab'
  for (let i = 0; i < 17; i++) {
    const glint = Math.sin(t * (1.85 + (i % 4) * 0.16) + i * 5.1)
    const x = 494 + ((i * 73) % 168) + glint * 6
    const y = 56 + ((i * 39) % 97)
    ctx.globalAlpha = (1 + glint) * 0.3 * (1 - (y - 56) / 109)
    ctx.lineWidth = 1.7
    ctx.beginPath()
    ctx.moveTo(x - 4, y)
    ctx.lineTo(x + 7 + 4 * glint, y)
    ctx.stroke()
  }
  ctx.restore()
}
