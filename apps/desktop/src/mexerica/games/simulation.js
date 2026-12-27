// The editor and the offline file use this same deterministic, DOM-free simulation.
/** @param {import('./project').Game} game */
export function createGame(game, start = 0) {
  const center = { x: 360, y: 296 }
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const state = { phase: 'ready', lives: game.lives, home: center, elapsed: 0 }
  const pace = 60 + game.speed * 24
  const turn = Math.PI * 2

  function load(index) {
    const level = game.levels[index]
    const home = level.home ? { x: level.home[0], y: level.home[1] } : center
    const enemies = Array.from({ length: level.enemies }, (_, i) => {
      const angle = (i / level.enemies) * turn + index * 0.68 + 0.44
      const x = center.x + Math.cos(angle) * 295
      const y = center.y + Math.sin(angle) * 187

      return { x, y, vx: Math.sin(angle), vy: -Math.cos(angle), angle }
    })

    Object.assign(state, {
      index,
      level,
      enemies,
      home,
      hits: 0,
      powers: 0,
      moved: false,
      patrolTime: 0,
      player: { ...home, vx: 0, vy: 0 },
      gems: [],
      shield: level.home && enemies.some((e) => distance(e, home) < 55) ? 1.65 : 0,
      cooldown: 0,
      cargo: false,
      score: 0,
      elapsed: 0,
      phase: 'ready',
    })

    // Old projects used their timer to place items. Never move authored points on a time edit.
    const limit =
      game.layout === 'fixed' ? 218 : Math.min(218, (118 * level.seconds) / level.target)
    if (level.points) {
      state.gems = level.points.map(([x, y]) => ({ x, y }))
    } else if (level.goal !== 'survive') {
      for (let i = 0; i < level.target; i++) {
        const angle = i * 2.4 + 0.9 * index - 0.74
        const radius = Math.min(limit, 112 + (i % 3) * 48)

        state.gems.push({
          x: center.x + radius * Math.cos(angle) * 1.21,
          y: center.y + radius * Math.sin(angle),
        })
      }
    }
  }

  function movePlayer(dt, input) {
    const { player, level } = state
    const dx = input.target ? input.target.x - player.x : input.x
    const dy = input.target ? input.target.y - player.y : input.y
    if (dx || dy) state.moved = true
    const length = Math.max(input.target ? 12 : 1, Math.hypot(dx, dy))
    const response = Math.min(1, dt * 22)

    player.vx += ((dx / length) * 340 - player.vx) * response
    player.vy += ((dy / length) * 340 + level.gravity * 34 - player.vy) * response

    function bound(value, min, max) {
      if (!level.wrap) return Math.max(min, Math.min(max, value))
      if (value > max) return min + value - max
      if (value < min) return max + value - min

      return value
    }

    player.x = bound(player.x + player.vx * dt, 15, 705)
    player.y = bound(player.y + player.vy * dt, 69, 525)
  }

  function moveEnemy(enemy, dt) {
    const { level, player, patrolTime: elapsed } = state
    if (level.ai === 'patrol') {
      const phase = enemy.angle + (elapsed * pace) / 228

      enemy.x = center.x + 295 * Math.cos(phase)
      enemy.y = center.y + 187 * Math.sin(phase + (elapsed * pace) / 460)

      return
    }

    if (level.ai === 'hunt') {
      const heading = Math.atan2(player.y - enemy.y, player.x - enemy.x)
      // Stagger pursuit so that a pack can be split with a tight turn.
      const intercept = heading + Math.sin(elapsed * 2 + enemy.angle) * 0.86
      const turnRate = dt * (2.1 + Math.cos(enemy.angle))

      enemy.vx += (Math.cos(intercept) - enemy.vx) * turnRate
      enemy.vy += (Math.sin(intercept) - enemy.vy) * turnRate
    }

    enemy.x += enemy.vx * pace * dt
    enemy.y += enemy.vy * pace * dt
    if (enemy.x < 18 || enemy.x > 702) enemy.vx *= -1
    if (enemy.y < 72 || enemy.y > 522) enemy.vy *= -1
    enemy.x = Math.min(702, Math.max(18, enemy.x))
    enemy.y = Math.min(522, Math.max(72, enemy.y))
  }

  function gather() {
    const { player, gems, level } = state
    if (state.cargo) {
      if (distance(player, state.home) > 38) return
      state.cargo = false
      state.score++
    } else {
      const i = gems.findIndex((gem) => distance(player, gem) < 29)
      if (i < 0) return
      gems.splice(i, 1)
      if (level.goal === 'deliver') state.cargo = true
      else state.score++
    }

    state.event = 'gem'
  }

  function activate() {
    const { power } = state.level

    if (state.phase !== 'playing' || !power || state.cooldown > 0) return
    state.powers++
    state.cooldown = 6
    if (power === 'shield') state.shield = 2
  }

  function attract(dt) {
    const { player, gems } = state

    for (const gem of gems) {
      const length = distance(player, gem)
      if (length > 205) continue
      const fraction = Math.min(1, (dt * 440) / Math.max(1, length))

      gem.x += (player.x - gem.x) * fraction
      gem.y += (player.y - gem.y) * fraction
    }
  }

  function tick(dt, input) {
    const { player, level } = state
    state.elapsed += dt
    state.shield = Math.max(0, state.shield - dt)
    state.cooldown = Math.max(0, state.cooldown - dt)
    const power = state.cooldown > 4 ? level.power : null

    movePlayer(dt, input)
    if (power === 'magnet' && !state.cargo) attract(dt)
    if (power !== 'freeze') state.patrolTime += dt
    for (const enemy of state.enemies) {
      if (power !== 'freeze') moveEnemy(enemy, dt)
      if (!state.shield && distance(enemy, player) < 27) {
        state.hits++
        state.lives--
        state.shield = 1.65
        state.event = 'hit'
        if (!state.lives) {
          state.phase = 'lose'
          return
        }
      }
    }

    gather()
    const timeout = state.elapsed >= level.seconds - 1e-9
    const success = level.goal === 'survive' ? timeout : state.score >= level.target

    if (success) {
      if (state.index + 1 === game.levels.length) state.phase = 'win'
      else load(state.index + 1)
      state.event = 'complete'
    } else if (timeout) state.phase = 'lose'
  }

  function step(seconds, input = { x: 0, y: 0 }) {
    state.event = null
    while (seconds > 0 && state.phase === 'playing') {
      const dt = Math.min(seconds, 1 / 120)

      tick(dt, input)
      seconds -= dt
    }
  }

  load(start)

  return { state, step, activate }
}
