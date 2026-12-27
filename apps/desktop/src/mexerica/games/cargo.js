// Rendered in the same coordinate space as the simulation, including the offline player.
export function createCargoArt(ctx, shape, oval, circle) {
  const white = '#fff8dd'
  const sea = '#4fffe3'
  const ink = '#0a2039'
  const gold = '#ffbf32'
  const tau = Math.PI * 2
  const fill = (color, path) => shape(ctx, color, path)

  function item(kind) {
    oval(0, 0, 22, 22, '#102439ba')
    circle(0, 0, 22, '#ffe7a073')
    if (kind === 'key') {
      ctx.rotate(-Math.PI / 4)
      fill('#ed8112', 'M-18 -2 H8 V5 H-6 V9 H-11 V5 H-14 V10 H-19Z')
      fill(gold, 'M-19 -4 H8 V3 H-7 V7 H-11 V3 H-15 V8 H-19Z')
      fill(white, 'M-19 -4 H4 V-2 H-19Z')
      oval(8, 0, 10.5, 10.5, '#e77414')
      oval(8, -1, 10.5, 10.5, gold)
      oval(9, -1, 5, 5, ink)
      fill(white, 'M0 -6 Q5 -15 15 -9 Q5 -9 0 -6')
    } else if (kind === 'battery') {
      fill(
        white,
        'M-6 -18 H6 V-15 H10 Q13 -15 13 -11 V13 Q13 17 9 17 H-9 Q-13 17 -13 13 V-11 Q-13 -15 -10 -15 H-6Z',
      )
      fill('#206339', 'M-10 -12 H10 V14 H-10Z')
      fill('#c8fa4b', 'M-10 -7 H10 V13 H-10Z')
      fill('#80cb33', 'M4 -7 H10 V13 H1Z')
      fill(ink, 'M0 -10 H6 L1 -2 H7 L-4 12 L-2 3 H-8Z')
    } else {
      ctx.rotate(0.48)
      fill(white, 'M-5 17 V-4 H5 V17Z')
      fill('#f57727', 'M-5 11 V3 H5 V11Z')
      fill('#ff9843', 'M-8 -4 Q-11 -9 -6 -15 L-5 -11 Q0 -15 -1 -20 Q12 -13 7 -4Z')
      fill('#ffec63', 'M-4 -4 Q-6 -8 0 -14 L1 -10 L4 -13 Q7 -8 4 -4Z')
      fill(white, 'M-2 -4 Q-3 -7 1 -9 L2 -4Z M-15 -11 L-8 -8 L-14 -8Z M14 -13 L9 -9 H13Z')
      fill(ink, 'M-7 -4 H7 V0 H-7Z')
    }
  }

  function turnToward(angle, destination, dt) {
    const delta = destination - angle
    const step = Math.max(0, dt) * 14
    return angle + Math.max(-step, Math.min(step, Math.atan2(Math.sin(delta), Math.cos(delta))))
  }

  // Keep the badge clear of the boat and ease it around the hull when nearing a boundary.
  let badge
  let badgeTime = 0
  function carry(state, x, y, t, gem) {
    if (!state.cargo) {
      badge = undefined
      return
    }
    const dx = x < 100 ? 1 : x > 620 ? -1 : Math.sign(Math.cos(badge ?? -Math.PI / 4))
    const dy = y < 150 ? 1 : y > 445 ? -1 : Math.sign(Math.sin(badge ?? -Math.PI / 4))
    const target = Math.atan2(dy, dx)
    badge =
      badge === undefined || !t ? target : turnToward(badge, target, state.elapsed - badgeTime)
    badgeTime = state.elapsed
    gem(
      Math.max(22, Math.min(698, x + 44 * Math.cos(badge))),
      Math.max(77, Math.min(517, y + 44 * Math.sin(badge))),
      t,
      state.level.item,
      true,
    )
  }

  let heading = 0
  let last = 0

  function boat(state, t) {
    const { player, home } = state
    // The engine applies a current even when the player has stopped steering.
    const vx = player.vx
    const vy = player.vy - state.level.gravity * 34
    const speed = state.moved ? Math.hypot(vx, vy) : 0
    const dt = state.elapsed - last
    if (state.phase === 'ready' || dt < 0) heading = home.x > 360 ? Math.PI : 0
    if (speed > 16) heading = turnToward(heading, Math.atan2(vy, vx), dt)
    last = state.elapsed
    ctx.rotate(heading)
    if (t && speed > 18) {
      ctx.save()
      const strength = Math.min(1, (speed - 18) / 100)
      ctx.globalAlpha = strength
      ctx.scale(Math.min(1, speed / 260), 1)
      const foam = ctx.createLinearGradient(-5, 0, -90, 0)
      foam.addColorStop(0, '#9dffefd2')
      foam.addColorStop(1, '#82ffea00')
      fill(
        foam,
        'M11 -10 Q-19 -14 -69 -31 C-18 -7 -71 -19 -92 -12 Q-21 -8 -75 0 Q-28 9 -96 13 C-45 19 -39 7 -72 31 Q-21 14 11 10Z',
      )
      fill('#cefff9ba', 'M15 -8 Q-8 -21 -47 -20 Q-19 -18 -8 -12Z M15 8 Q-13 22 -58 23 Q-18 18 1 9Z')
      for (let i = 0; i < 14; i++) {
        const f = (i * 0.47 + t * 2) % 1
        ctx.globalAlpha = strength * Math.sin(f * Math.PI) ** 2
        oval(
          -19 - f * 57,
          (i % 2 ? 1 : -1) * (9 + f * 12 + Math.sin(i * 11) * 4),
          4 - f * 2,
          1.4,
          '#ddfff6a6',
        )
      }
      ctx.restore()
    }
    fill(ink, 'M-24 -8 H-18 V8 H-24Z M-21 -15 Q9 -21 27 0 Q10 20 -21 15Z')
    fill(sea, 'M-19 -14 Q7 -18 25 0 Q7 18 -19 14Z')
    fill(white, 'M-17 -11 Q8 -15 25 0 Q7 15 -17 11Z')
    fill('#11829b', 'M-17 -8 H3 Q12 0 3 8 H-17Z')
    fill(ink, 'M-3 -10 Q11 0 -3 10 H4 Q14 0 4 -10Z')
    fill('#8bdeef', 'M-1 -9 Q6 -6 6 1 Q5 -2 -1 -9')
    fill('#ff7736', 'M-15 -6 H-8 L-5 0 L-8 6 H-15Z')
    fill('#ffc640', 'M-15 -6 H-8 L-10 -1 H-15Z')
    fill('#f8961f', 'M10 -8 L14 -6 V6 L10 8Z')
    fill('#00bfb8', 'M15 -3 L22 0 L15 3 L17 0Z')
    fill('#5f95be', 'M-24 -5 H-19 V5 H-24Z')
  }

  function dock(state, t) {
    const { level, score, home, cargo } = state
    const side = (home.x >= 80 && home.x <= 360) || home.x > 640 ? -1 : 1
    const progress = score / level.target
    ctx.save()
    ctx.translate(home.x, home.y)
    oval(0, 0, 38, 38, cargo ? '#ffd94136' : '#acfff812')
    circle(0, 0, 38, cargo ? gold : sea + 'aa')
    if (score) {
      ctx.strokeStyle = gold
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.arc(0, 0, 38, -tau / 4, tau * (progress - 0.25))
      ctx.stroke()
    }
    // The tower faces the playable part of the channel. The boat starts alongside it.
    ctx.translate(56 * side, Math.min(26, 507 - home.y))
    ctx.scale(-side, 1)
    const light = level.item === 'flare' || (score > 0 && level.item !== 'key')
    if (light) {
      const signal = level.item === 'flare'
      const length = signal ? 125 + progress * 75 : 60 + progress * 36
      const beam = ctx.createLinearGradient(0, 0, 100, 0)
      beam.addColorStop(0, signal ? '#ff8629ee' : '#fff1aedd')
      beam.addColorStop(1, signal ? '#ff640000' : '#ffdb4f00')
      ctx.save()
      ctx.translate(1, -24)
      ctx.rotate((signal ? -0.24 : -0.08) + 0.07 * Math.sin(t * 1.4))
      ctx.scale(length / 100, signal ? 1.25 : 1)
      fill(beam, 'M0 -3 L100 -18 V18 L0 3Z')
      if (signal) fill('#fff39baa', 'M0 -3 L93 0 L0 4Z')
      ctx.restore()
    }
    fill('#975737', 'M0 12 L29 -7 L31 -1 L7 21Z')
    fill('#eebe80', 'M0 10 L28 -8 L30 -4 L4 16Z')
    oval(0, 23, 24, 8, '#0b355c')
    oval(0, 20, 23, 7, '#edb978')
    fill(ink, 'M-17 21 L-12 -14 H-17 V-20 H-12 V-30 L0 -41 L12 -30 V-20 H17 V-14 H12 L17 21Z')
    fill(white, 'M-14 19 L-10 -14 H10 L14 19Z M-13 -30 L0 -40 L13 -30Z')
    fill('#fb593d', 'M-10 -14 H10 L12 3 H-12Z')
    fill('#23355a4b', 'M-14 19 L-10 -14 H-4 L-6 19Z')
    fill(white, 'M-16 -19 H16 V-15 H-16Z M-11 -30 V-19 H-9 V-30Z M9 -30 V-19 H11 V-30Z')
    if (score && level.item === 'key') oval(0, 14, 12, 11, '#ffbc4775')
    fill(score ? gold : ink, 'M-5 19 V11 A5 5 0 0 1 5 11 V19Z')
    if (light) {
      oval(0, -24, 18, 17, '#ffcf4344')
      oval(0, -24, 8, 7, gold)
      oval(0, -24, 5, 5, '#fffeda')
    } else oval(0, -24, 4, 4, '#5091aa')
    for (let i = 0; i < level.target; i++) {
      const a = (i - (level.target - 1) / 2) * Math.min(0.46, 2.5 / level.target)
      oval(Math.sin(a) * 23, 21 + Math.cos(a) * 7, 2.5, 2.5, i < score ? gold : ink)
    }
    ctx.restore()
  }
  return { item, boat, dock, carry }
}
