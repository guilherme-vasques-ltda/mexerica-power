/** @param {CanvasRenderingContext2D} ctx */
export function createArt(ctx, theme, labels, images = {}, layout) {
  const fixed = layout === 'fixed'
  const [sky, deep, accent] = {
    reef: ['#137e96', '#071c42', '#4fffe3'],
    grove: ['#44714c', '#092136', '#c8ff80'],
    orbit: ['#492b75', '#101333', '#9beaff'],
  }[theme]
  const white = '#fff9e7'
  const ink = '#101933'
  const gold = '#ffbd36'
  const tau = 2 * Math.PI
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const backdrop = document.createElement('canvas')
  backdrop.width = ctx.canvas.width
  backdrop.height = ctx.canvas.height
  const bg = backdrop.getContext('2d')
  bg.setTransform(ctx.getTransform())

  function oval(x, y, rx, ry, color, c = ctx) {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, tau)
    c.fill()
  }

  const paths = new Map()

  function shape(c, color, path) {
    if (!paths.has(path)) paths.set(path, new Path2D(path))
    c.fillStyle = color
    c.fill(paths.get(path))
  }

  function circle(x, y, r, color, c = ctx) {
    c.strokeStyle = color
    c.lineWidth = 2
    c.beginPath()
    c.arc(x, y, r, 0, tau)
    c.stroke()
  }

  function landscape() {
    const light = bg.createRadialGradient(260, 70, 0, 340, 154, 500)
    light.addColorStop(0, sky)
    light.addColorStop(1, deep)
    bg.fillStyle = light
    bg.fillRect(0, 0, 720, 540)
    if (theme === 'orbit') {
      oval(615, 87, 132, 132, '#a678dd55', bg)
      oval(580, 58, 140, 140, '#282458', bg)
      shape(bg, '#ffd5f261', 'M381 235 Q710 155 794 12 Q756 141 381 235')
      circle(615, 87, 174, '#dacaf42d', bg)
      for (let i = 0; i < 5; i++) {
        bg.save()
        bg.translate(112 + 96 * i, 67 + ((i * 123) % 370))
        shape(bg, '#efc4ff55', 'M0 -8 L1 -1 L8 0 L1 1 L0 8 L-1 1 L-8 0 L-1 -1Z')
        bg.restore()
      }
      return
    }
    shape(bg, '#d6fff810', 'M224 52 H312 L64 439 Z M350 52 H386 L181 466Z M495 52 H660 L376 512Z')
    shape(bg, deep + '88', 'M0 362 Q156 500 348 471 T720 320 V540 H0Z')
    shape(bg, deep, 'M0 416 Q236 545 439 496 T720 391 V540 H0Z')
    for (let i = 0; i < 30; i++) {
      bg.save()
      bg.translate((i * 109) % 720, 548)
      bg.scale(i % 2 ? 1 : -1, 0.45 + ((i * 1.51) % 1.3))
      if (theme === 'reef') {
        shape(bg, '#20708a85', 'M0 0 Q-42 -71 17 -121 Q-10 -63 8 0 M0 0 Q42 -24 29 -76 Q8 -47 0 0')
        shape(bg, '#0e415c', 'M0 0 Q-9 -66 -36 -67 Q-34 -17 0 0')
      } else {
        shape(bg, '#103733', 'M-32 0 L-10 -41 H-25 L0 -117 L25 -41 H10 L32 0Z')
      }
      bg.restore()
    }
  }
  const lagoon = fixed && theme === 'reef'
  const cargoArt = createCargoArt(ctx, shape, oval, circle)
  if (lagoon) paintLagoon(bg)
  else landscape()

  function sprite(image, size) {
    if (!image?.complete || !image.naturalWidth) return false
    const scale = size / Math.max(image.naturalWidth, image.naturalHeight)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale

    ctx.drawImage(image, -width / 2, -height / 2, width, height)
    return true
  }

  function gem(x, y, t, item, carried = false) {
    ctx.save()
    const bob = item ? (carried ? 0 : 2 * Math.sin(t * 4)) : 2 * Math.sin(t * 4 + x)
    ctx.translate(x, y + bob)
    if (carried) ctx.scale(0.8, 0.8)
    oval(0, 0, 24, 24, '#ffbf2521')
    if (item && !images.gem?.naturalWidth) {
      cargoArt.item(item)
      ctx.restore()
      return
    }
    if (sprite(images.gem, 36)) {
      ctx.restore()
      return
    }
    if (fixed && theme === 'grove') {
      shape(ctx, gold, 'M-9 -10 Q-19 5 0 18 Q19 5 9 -10Z')
      shape(ctx, white, 'M-15 -3 Q-15 -15 1 -14 L6 -21 L9 -19 L6 -13 Q15 -11 15 -3Z')
    } else if (fixed && theme === 'orbit') {
      shape(ctx, gold, 'M0 -20 L6 -6 L19 0 L6 6 L0 20 L-6 6 L-19 0 L-6 -6Z')
      oval(0, 0, 5, 5, white)
    } else {
      shape(ctx, '#fff2bc', 'M0 -17 L14 -2 L0 17 L-14 -2Z')
      shape(ctx, gold, 'M0 -13 L11 -2 L0 13 L-11 -2Z')
      shape(ctx, '#fff68d', 'M0 -13 L0 -2 L-11 -2Z')
      shape(ctx, '#f17a16', 'M0 -2 H11 L0 13Z')
    }
    shape(ctx, white, 'M-9 -16 L-8 -11 L-3 -10 L-8 -9 L-9 -4 L-10 -9 L-15 -10 L-10 -11Z')
    ctx.restore()
  }

  function hazard(enemy, t, frozen) {
    const color = frozen ? '#72eaff' : '#ff546e'

    ctx.save()
    ctx.translate(enemy.x, enemy.y)
    if (sprite(images.hazard, 44)) {
      circle(0, 0, 24, color)
      ctx.restore()
      return
    }
    if (fixed && theme === 'reef') {
      ctx.rotate(0.18 * Math.sin(t * 5))
      shape(ctx, color, 'M-18 5 L-14 23 L-7 12 L0 25 L7 12 L14 23 L18 5Z')
    } else if (fixed && theme === 'grove') {
      shape(ctx, color, 'M-15 -7 L-29 -17 L-20 10 L-8 4 L8 4 L20 10 L29 -17 L15 -7Z')
    } else {
      ctx.save()
      ctx.rotate(t + enemy.angle)
      for (let i = 0; i < 7; i++) {
        ctx.rotate(tau / 7)
        shape(ctx, color, 'M-8 -12 L0 -24 L8 -12Z')
      }
      ctx.restore()
    }
    oval(0, 0, 18, 18, color)
    oval(0, 1, 14, 14, '#411834')
    shape(ctx, white, 'M-11 -4 L-2 0 Q-11 9 -11 -4 M11 -4 L2 0 Q11 9 11 -4')
    ctx.restore()
  }

  function hero(state, t) {
    const { x, y, vx, vy } = state.player
    const boat = lagoon && !images.hero?.naturalWidth
    const px = boat ? Math.max(27, Math.min(693, x)) : x
    const py = boat ? Math.max(81, Math.min(513, y)) : y

    ctx.save()
    ctx.translate(px, py)
    if (state.shield > 0) {
      oval(0, 0, 30, 30, accent + '44')
      circle(0, 0, 30, accent)
    }
    if (state.cooldown > 4 && state.level.power === 'magnet') circle(0, 0, 205, gold)
    if (boat) cargoArt.boat(state, t)
    else {
      if (!reduced && Math.hypot(vx, vy) > 18) {
        ctx.save()
        ctx.rotate(Math.atan2(vy, vx))
        shape(ctx, accent + '66', 'M0 -12 L-57 0 L0 12Z')
        ctx.restore()
      }
      ctx.rotate(vx / 900)
      if (!sprite(images.hero, 50)) {
        if (fixed && theme === 'orbit') {
          shape(ctx, white, 'M-25 17 L0 -28 L25 17 L10 12 L0 18 L-10 12Z')
          shape(ctx, accent, 'M-8 14 L0 26 L8 14Z')
        } else {
          shape(ctx, accent, 'M-10 4 Q-28 -1 -27 17 L-10 13 M10 4 Q28 -1 27 17 L10 13')
          shape(ctx, white, 'M-17 -4 L-15 -25 L0 -13 L15 -25 L17 -4Z')
          oval(0, 0, 20, 19, white)
        }
        oval(0, 2, 16, 12, ink)
        for (const eye of [-6, 6]) oval(eye + vx / 140, 2 + vy / 190, 2.5, 4, accent)
      }
    }
    ctx.restore()
    if (state.level.item) cargoArt.carry(state, px, py, t, gem)
    else if (state.cargo) gem(x, y < 113 ? y + 36 : y - 36, t)
  }

  function text(value, x, y, size, limit = 720) {
    ctx.fillStyle = white
    ctx.font = 'bold ' + size + 'px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(value, x, y, limit)
  }

  function hud(state) {
    const { level, index, elapsed, lives, phase, score } = state
    ctx.fillStyle = ink
    ctx.fillRect(0, 0, 720, 54)
    text(labels.level + ' ' + (index + 1), 93, 27, 25, 160)
    shape(ctx, '#ff6779', 'M224 41 C194 22 216 5 224 19 C232 5 254 22 224 41')
    text(lives, 258, 27, 26)
    if (level.goal !== 'survive') {
      gem(354, 27, 0, level.item)
      text(score + ' / ' + level.target, 435, 27, 25, 112)
    }
    const seconds = Math.max(0, Math.ceil(level.seconds - elapsed))
    circle(561, 27, 13, accent)
    shape(ctx, accent, 'M560 18 H562 V26 L568 30 L567 32 L560 28Z')
    text(Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'), 636, 27, 27)
    ctx.fillStyle = accent
    ctx.fillRect(0, 52, (seconds / level.seconds) * 720, 2)
    if (phase === 'paused' || phase === 'win' || phase === 'lose') {
      ctx.fillStyle = '#0a1227b8'
      ctx.fillRect(0, 54, 720, 486)
      text(labels[phase === 'paused' ? 'resume' : phase], 360, 296, 54, 640)
    }
  }

  let burst
  return (state) => {
    const t = reduced ? 0 : state.elapsed
    const { level, home, player } = state

    if (state.phase === 'ready') burst = null
    ctx.drawImage(backdrop, 0, 0, 720, 540)
    const image = images.background

    if (image?.complete && image.naturalWidth) {
      const scale = Math.max(720 / image.naturalWidth, 486 / image.naturalHeight)
      const w = image.naturalWidth * scale
      const h = image.naturalHeight * scale

      ctx.drawImage(image, 360 - w / 2, 297 - h / 2, w, h)
      ctx.fillStyle = '#05122544'
      ctx.fillRect(0, 54, 720, 486)
    }
    if (fixed && theme === 'reef') {
      if (!image?.naturalWidth) tide(ctx, t, state.level.gravity)
    } else
      for (let i = 1; i < 90; i++) {
        const x = (i * 311) % 720
        const y = 540 - ((i * 131 + t * 6) % 540)
        const r = 1 + (i % 3) * 0.5

        if (theme === 'reef' && i % 6 === 0) circle(x, y, r * 3, '#afffff45')
        else oval(x, y, r, r, '#ffffd764')
      }
    if (lagoon && level.goal === 'deliver') cargoArt.dock(state, t)
    else if (level.goal === 'deliver') {
      oval(home.x, home.y, 38, 38, '#ffffff22')
      circle(home.x, home.y, 38, state.cargo ? gold : accent)
      circle(home.x, home.y, 46 + 3 * Math.sin(t * 6), accent + '77')
      ctx.save()
      ctx.translate(home.x, home.y)
      if (fixed && state.score) {
        ctx.strokeStyle = gold
        ctx.lineWidth = 5
        ctx.beginPath()
        ctx.arc(0, 0, 38, -tau / 4, tau * (state.score / level.target - 0.25))
        ctx.stroke()
      }
      shape(ctx, white, 'M-14 -1 L0 -14 L14 -1 H10 V11 H-10 V-1Z')
      ctx.restore()
    }
    if (state.cargo) ctx.globalAlpha = 0.42
    for (const item of state.gems) gem(item.x, item.y, t, level.item)
    ctx.globalAlpha = 1
    for (const enemy of state.enemies)
      hazard(enemy, t, level.power === 'freeze' && state.cooldown > 4)
    hero(state, t)
    if (state.event === 'gem' || state.event === 'hit') {
      burst = { ...player, t, color: state.event === 'gem' ? gold : '#ff546e' }
    }
    if (burst && !reduced && t >= burst.t && t < burst.t + 0.45) {
      const age = (t - burst.t) / 0.45
      const r = 25 + age * 42

      for (let i = 0; i < 12; i++) {
        oval(
          burst.x + r * Math.cos(i * 2.4),
          burst.y + r * Math.sin(i * 2.4),
          3 * (1 - age),
          3 * (1 - age),
          burst.color,
        )
      }
    }
    hud(state)
  }
}
