// Shipped inline alongside simulation.js and gameArt.js in the offline document.
/** @param {import('./project').Game} game
 * @param {import('./project').Labels} labels */
export function runGame(game, labels, startIndex = 0, media = {}) {
  const page = document.body
  const heading = document.createElement('h1')
  const story = document.createElement('p')
  const canvas = document.createElement('canvas')
  const board = document.createElement('section')
  board.append(canvas)
  const help = document.createElement('p')
  const nav = document.createElement('nav')

  heading.textContent = game.title
  const density = Math.min(2, Math.max(1, window.devicePixelRatio))
  canvas.width = Math.round(720 * density)
  canvas.height = Math.round(540 * density)
  const ctx = canvas.getContext('2d')
  ctx.scale(canvas.width / 720, canvas.height / 540)
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', game.title)
  help.setAttribute('aria-live', 'polite')
  story.dir = 'auto'
  story.setAttribute('aria-live', 'polite')
  page.append(heading, story, board, help, nav)

  const assets = loadGameMedia(media)
  const draw = createArt(ctx, game.theme, labels, assets.images, game.layout)
  const keys = new Set()
  let session = createGame(game, startIndex)
  let pointer = null
  let target
  let frame = 0
  let lastTime = 0
  let audio
  let extraTouch = null
  let handledTouch = null
  let voiced = false

  function narrate() {
    if (!voiced && audio && session.state.index === 0 && session.state.phase === 'playing')
      voiced = assets.play('voice', audio)
  }

  function button(id, action) {
    const control = document.createElement('button')

    control.textContent = labels[id]
    control.id = id
    control.onclick = action
    nav.append(control)

    return control
  }

  function beep(event) {
    if (!audio || !event) return
    const final = event !== 'complete' || session.state.phase === 'win'
    if (event !== 'power' && final && assets.play(event, audio)) return
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    const now = audio.currentTime

    osc.frequency.value = { gem: 760, hit: 125, complete: 980, power: 420 }[event]
    osc.frequency.exponentialRampToValueAtTime(event === 'hit' ? 52 : 1320, now + 0.14)
    gain.gain.setValueAtTime(0.07, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
    osc.connect(gain).connect(audio.destination)
    osc.start()
    osc.stop(now + 0.19)
  }

  const play = button('play', toggle)
  // Dragging the hero suppresses click for a second finger. Keep ordinary clicks for keyboard users.
  const power = button('power', (e) => {
    if (e.pointerType !== 'touch' || e.pointerId !== handledTouch) activate()
  })
  power.onpointerdown = (e) => {
    if (e.pointerType !== 'touch') return
    if (handledTouch === e.pointerId) handledTouch = null
    if (!e.isPrimary && !power.disabled && pointer !== null && canvas.hasPointerCapture(pointer))
      extraTouch = e.pointerId
  }
  power.onpointercancel = (e) => {
    if (extraTouch === e.pointerId) extraTouch = null
  }
  power.onpointerup = (e) => {
    if (e.pointerId !== extraTouch) return
    extraTouch = null
    handledTouch = e.pointerId
    if (document.elementFromPoint(e.clientX, e.clientY) === power) activate()
  }
  button('restart', () => start())
  const sound = button('sound', (e) => {
    if (audio) {
      assets.stop()
      void audio.close()
      audio = null
    } else {
      audio = new AudioContext()
      beep('power')
      narrate()
    }
    sound.setAttribute('aria-pressed', String(!!audio))
    if (e.detail > 0 && session.state.phase === 'playing') canvas.focus({ preventScroll: true })
  })

  sound.setAttribute('aria-pressed', 'false')
  sound.disabled = !window.AudioContext

  function sync() {
    const { phase, index, level, lives, score, cooldown } = session.state
    const playing = phase === 'playing'
    const result = phase === 'win' || phase === 'lose'
    const data = page.dataset

    if (data.lives !== String(lives)) data.lives = String(lives)
    if (data.score !== String(score)) data.score = String(score)
    if (data.phase !== phase || data.level !== String(index + 1)) {
      data.level = String(index + 1)
      const { elapsed, hits, powers, moved } = session.state
      const first = index === 0
      const next = phase === 'ready' && index > startIndex
      const reason = lives ? 'time' : 'lives'
      const goal = level.goal === 'deliver' && level.home ? 'deliverHome' : level.goal
      const controls = labels[game.controls ?? 'controls']

      if (result) {
        data.elapsedMs = String(Math.round(elapsed * 1000))
        data.hits = String(hits)
        data.powers = String(powers)
        data.moved = String(moved)
        data.reason = phase === 'win' ? 'win' : reason
      } else if (data.reason) {
        for (const key of ['elapsedMs', 'hits', 'powers', 'moved', 'reason']) delete data[key]
      }
      data.phase = phase
      story.textContent =
        phase === 'win'
          ? (game.story?.ending ?? '')
          : [first && game.story?.opening, level.beat].filter(Boolean).join(' ')
      const retry = phase === 'lose' && index > startIndex
      play.hidden = result && !retry
      play.textContent = labels[{ playing: 'pause', paused: 'resume' }[phase] ?? 'play']
      if (retry) play.textContent = labels.retry + ' · ' + labels.level + ' ' + (index + 1)
      power.hidden = !level.power || result
      if (next) {
        board.append(play)
        play.textContent = '✓ ' + labels.level + ' ' + index + ' · ' + labels.next + ' →'
        play.focus({ preventScroll: true })
      } else if (play.parentNode === board) nav.prepend(play)
      help.textContent = result ? labels[phase] : labels[goal] + ' · ' + controls
      if (phase === 'lose') help.textContent += ' · ' + (lives ? labels.timeout : labels.noLives)
    }

    if (level.power) {
      const name = labels[level.power] + (cooldown > 0 ? ' · ' + Math.ceil(cooldown) : ' ␣')

      if (power.textContent !== name) power.textContent = name
      power.disabled = !playing || cooldown > 0
    }
    draw(session.state)
  }

  function clearInput() {
    keys.clear()
    extraTouch = null
    target = null
    pointer = null
  }

  function loop(time) {
    const seconds = Math.min(0.1, (time - lastTime) / 1000)
    const down = (dir, letter) => Number(keys.has('Arrow' + dir) || keys.has('Key' + letter))

    lastTime = time
    session.step(seconds, {
      x: down('Right', 'D') - down('Left', 'A'),
      y: down('Down', 'S') - down('Up', 'W'),
      target,
    })
    beep(session.state.event)
    sync()
    if (session.state.phase === 'playing') frame = requestAnimationFrame(loop)
    else clearInput()
  }

  function pause() {
    if (session.state.phase !== 'playing') return
    cancelAnimationFrame(frame)
    clearInput()
    assets.stop()
    session.state.phase = 'paused'
    sync()
  }

  function start(index = startIndex) {
    cancelAnimationFrame(frame)
    clearInput()
    assets.stop()
    voiced = false
    session = createGame(game, index)
    toggle()
  }

  function toggle() {
    if (session.state.phase === 'playing') return pause()
    if (session.state.phase === 'win') return start()
    if (session.state.phase === 'lose') return start(session.state.index)

    canvas.focus({ preventScroll: true })
    session.state.phase = 'playing'
    narrate()
    lastTime = performance.now()
    sync()
    frame = requestAnimationFrame(loop)
  }

  function activate() {
    if (power.disabled || power.hidden || session.state.cooldown > 0) return
    session.activate()
    beep('power')
    canvas.focus({ preventScroll: true })
  }

  const movement = new Set([
    'ArrowLeft',
    'ArrowUp',
    'ArrowRight',
    'ArrowDown',
    'KeyA',
    'KeyW',
    'KeyD',
    'KeyS',
  ])

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.altKey || e.ctrlKey) return
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return
    if (e.code === 'Space' && e.repeat) {
      e.preventDefault()
      return
    }
    if (movement.has(e.code)) {
      // A stray movement key must not skip the next chapter. Enter or Space on Play continues.
      if (session.state.phase === 'ready' && session.state.index > startIndex) {
        e.preventDefault()
        return
      }
      if (!e.repeat && session.state.phase === 'ready') toggle()
      keys.add(e.code)
      target = null
    } else if (!e.repeat && e.code === 'Space') activate()
    else if (!e.repeat && e.code === 'KeyP') toggle()
    else if (!e.repeat && e.code === 'KeyR')
      start(session.state.phase === 'lose' ? session.state.index : startIndex)
    else if (e.code === 'Escape') pause()
    else return
    e.preventDefault()
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  window.addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })

  function point(e) {
    if (pointer !== e.pointerId) return
    const box = canvas.getBoundingClientRect()

    target = {
      x: ((e.clientX - box.left) * 720) / box.width,
      y: ((e.clientY - box.top) * 540) / box.height,
    }
  }

  canvas.onpointerdown = (e) => {
    if (pointer !== null || e.button !== 0) return
    if (session.state.phase === 'ready' && session.state.index > startIndex) return
    if (session.state.phase === 'ready' || session.state.phase === 'paused') toggle()
    if (session.state.phase !== 'playing') return
    pointer = e.pointerId
    canvas.setPointerCapture(pointer)
    point(e)
  }
  canvas.onpointermove = point
  canvas.onlostpointercapture = (e) => {
    if (pointer !== e.pointerId) return
    pointer = null
    target = null
  }

  for (const image of Object.values(assets.images)) {
    if (!image.complete) image.addEventListener('load', () => draw(session.state), { once: true })
  }
  sync()
}
