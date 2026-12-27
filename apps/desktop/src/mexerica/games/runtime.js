// Shipped inline alongside simulation.js and gameArt.js in the offline document.
/** @param {import('./project').Game} game
 * @param {import('./project').Labels} labels */
export function runGame(game, labels, startIndex = 0) {
  const page = document.body
  const heading = document.createElement('h1')
  const canvas = document.createElement('canvas')
  const help = document.createElement('p')
  const nav = document.createElement('nav')

  heading.textContent = game.title
  canvas.width = 720
  canvas.height = 540
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', game.title)
  help.setAttribute('aria-live', 'polite')
  page.append(heading, canvas, help, nav)

  const draw = createArt(canvas.getContext('2d'), game.theme, labels)
  const keys = new Set()
  let session = createGame(game, startIndex)
  let pointer = null
  let target
  let frame = 0
  let lastTime = 0
  let audio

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
  const power = button('power', activate)
  button('restart', start)
  const sound = button('sound', () => {
    if (audio) {
      void audio.close()
      audio = null
    } else {
      audio = new AudioContext()
      beep('power')
    }
    sound.setAttribute('aria-pressed', String(!!audio))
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
      data.phase = phase
      play.hidden = result
      play.textContent = labels[{ playing: 'pause', paused: 'resume' }[phase] ?? 'play']
      power.hidden = !level.power || result
      help.textContent = result ? labels[phase] : labels[level.goal] + ' · ' + labels.controls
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
    session.state.phase = 'paused'
    sync()
  }

  function start() {
    cancelAnimationFrame(frame)
    clearInput()
    session = createGame(game, startIndex)
    toggle()
  }

  function toggle() {
    if (session.state.phase === 'playing') return pause()
    if (session.state.phase === 'win' || session.state.phase === 'lose') return start()

    canvas.focus({ preventScroll: true })
    session.state.phase = 'playing'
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
      if (!e.repeat && session.state.phase === 'ready') toggle()
      keys.add(e.code)
      target = null
    } else if (!e.repeat && e.code === 'Space') activate()
    else if (!e.repeat && e.code === 'KeyP') toggle()
    else if (!e.repeat && e.code === 'KeyR') start()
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
      x: ((e.clientX - box.left) * canvas.width) / box.width,
      y: ((e.clientY - box.top) * canvas.height) / box.height,
    }
  }

  canvas.onpointerdown = (e) => {
    if (pointer !== null || e.button !== 0) return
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

  sync()
}
