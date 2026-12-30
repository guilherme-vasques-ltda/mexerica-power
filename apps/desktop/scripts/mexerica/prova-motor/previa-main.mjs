import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { app, BrowserWindow, nativeImage, screen, systemPreferences } from 'electron'
import {
  createLiveCapture,
  FRAME_GRID,
} from '../../../electron/main/mexerica/skyberga/capture-adapter.ts'
import { startSkybergaInputGuard } from '../../../electron/main/mexerica/skyberga/input-guard.ts'
import { createLiveController } from '../../../electron/main/skyberga/live/live-controller.ts'
import { withMicrophonePermission } from '../../../electron/main/skyberga/live/live-audio.ts'
import { permitsLive } from '../../../electron/main/skyberga/live/live-preferences.ts'

const raiz = process.env.PROVA_PREVIA
const helper = path.join(raiz, 'guard.exe')
const form = path.join(raiz, 'form.exe')
const relatorio = { host: 'Windows virtual', monitores: 0, casos: [] }
const saida = path.join(raiz, 'previa.json')
const guardar = () => writeFileSync(saida, `${JSON.stringify(relatorio)}\n`)
const filhos = []
const registro = (nome, estado, inicio) => {
  relatorio.casos.push({
    nome,
    estado,
    ...(inicio === undefined ? {} : { ms: Math.round(performance.now() - inicio) }),
  })
  guardar()
}
const teste = async (nome, fazer) => {
  const inicio = performance.now()

  try {
    const ok = Boolean(await fazer())
    registro(nome, ok ? 'passou' : 'falhou', inicio)
    return ok
  } catch {
    registro(nome, 'falhou', inicio)
    return false
  }
}
const ate = async (ler, limite = 5000) => {
  const fim = performance.now() + limite
  do {
    const valor = await ler()
    if (valor) return valor
    await sleep(75)
  } while (performance.now() < fim)
  return null
}
const frente = () => ler(helper, ['--surface'])
function ler(exe, args) {
  const r = spawnSync(exe, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 2300 })
  if (r.status !== 0 || !r.stdout) return null

  try {
    return JSON.parse(r.stdout.toString('utf8'))
  } catch {
    return null
  } finally {
    r.stdout.fill(0)
  }
}

async function janela(tipo) {
  const arquivo = path.join(raiz, `${tipo}.txt`)
  const processo = spawn(form, [tipo, arquivo], { stdio: 'ignore' })
  processo.on('error', () => {})
  filhos.push(processo)
  const visto = await ate(() => existsSync(arquivo) && readFileSync(arquivo, 'utf8'))
  if (!visto) throw new Error('fixture')
  const [id, x, y] = visto.split(',')
  const click = () => existsSync(`${arquivo}.click`)
  const entrada = (tipo) =>
    spawnSync(form, ['input', id, x, y, tipo], { stdio: 'ignore', timeout: 2000 }).status === 0
  const ver = () =>
    ate(() => {
      const atual = frente()
      return atual?.appPid === processo.pid && atual.windowId === Number(id) && atual.focused
        ? atual
        : null
    })

  return { id, processo, click, entrada, ver }
}

async function executar() {
  relatorio.monitores = screen.getAllDisplays().length
  const hud = new BrowserWindow({ show: false, width: 160, height: 80 })
  if (relatorio.monitores < 2) registro('mixed scales and left monitor', 'host sem segundo monitor')
  registro('physical mouse and keyboard', 'host virtual; entrada injetada')
  const config = {
    provider: 'gemini_live',
    credentialSource: 'cloud',
    voiceEnabled: false,
    videoEnabled: true,
    maxFps: 1,
  }
  const prefs = { enabled: true, liveConsent: true, liveConfig: config }

  delete process.env.MEXERICA_SKYBERGA_WINDOWS_LIVE
  await teste('preview off without opt-in', () => !permitsLive(config, prefs))
  process.env.MEXERICA_SKYBERGA_WINDOWS_LIVE = '1'
  await teste('preview on for matching consent and selection', () => permitsLive(config, prefs))
  await teste(
    'absent consent refuses preview',
    () => !permitsLive(config, { ...prefs, liveConsent: false }),
  )
  const statusMic = systemPreferences.getMediaAccessStatus('microphone')
  if (statusMic === 'denied' || statusMic === 'restricted') {
    await teste('OS microphone denial blocks before opening', async () => {
      let opened = false
      const open = withMicrophonePermission(systemPreferences, async () => {
        opened = true
        throw new Error('fixture')
      })
      try {
        await open(AbortSignal.timeout(1000), config)
      } catch {
        return !opened
      }
      return false
    })
  } else registro('OS microphone absence', 'host não sinalizou recusa do sistema')

  const ordinary = await janela('ordinary')
  const visto = await ordinary.ver()
  if (!(await teste('native foreground identifies the test form', () => visto))) return
  const scope = { sessionId: 'fixture-preview', generation: 1 }
  const events = []
  const gestures = []
  const guard = startSkybergaInputGuard(helper, process.execPath, {
    onEvent: (event) => events.push(event.type),
    onPointing: (kind) => gestures.push(kind),
    personStarted: () => true,
  })
  const capture = createLiveCapture({
    executable: helper,
    excludedWindows: () => [],
    look: async () => frente(),
  })
  const png = async (seen, authorize, bounds) =>
    capture(seen, AbortSignal.timeout(2800), authorize, bounds)
  const admits = (seen) => seen?.focused === true && seen.appPid === ordinary.processo.pid
  let live

  try {
    if (
      !(await teste('native input guard sees ordinary control', () =>
        ate(() => guard.isAvailable() && guard.health().tapActive && !guard.health().secureInput),
      ))
    )
      return
    let frames = 0
    let opens = 0
    let closes = 0
    let mics = 0
    const grant = {
      ...scope,
      deviceId: 'fixture',
      userId: 'fixture',
      conversationId: 'fixture',
      mode: 'act',
    }
    live = createLiveController({
      grant: () => grant,
      consent: (selected) => permitsLive(selected, prefs),
      blocked: () => (guard.health().secureInput ? 'secure_input' : null),
      connect: async () => {
        opens++
        return {
          audio() {
            mics++
            return false
          },
          frame() {
            frames++
            return true
          },
          mute() {},
          interrupt() {},
          close() {
            closes++
          },
        }
      },
      openAudio: async () => {
        mics++
        throw new Error('screen-only fixture')
      },
      capture: async (_grant, signal) => {
        const target = frente()
        if (!admits(target)) return null
        const bytes = await capture(target, signal, admits)
        if (!bytes) return null
        try {
          const image = nativeImage.createFromBuffer(bytes)
          return image.isEmpty()
            ? null
            : { grid: image.resize(FRAME_GRID).toBitmap(), picture: image.toJPEG(68) }
        } finally {
          bytes.fill(0)
        }
      },
      tool: async () => ({ ok: false, reason: 'failed' }),
      cancelTools() {},
    })
    live.sync(scope)
    const start = () => live.command({ ...scope, type: 'startLive', config })
    const stop = () => live.command({ ...scope, type: 'stopLive' })
    await teste('configuration alone does not open Live', () => opens === 0)
    await teste(
      'screen-only Live sends to an in-memory receiver',
      async () =>
        (await start()).ok &&
        (await ate(() => frames > 0 && live.snapshot()?.broadcast.framesSent > 0)),
    )
    await teste('screen-only Live never opens microphone', () => mics === 0)
    prefs.liveConsent = false
    live.recheck()
    await teste(
      'revocation closes Live and refuses restart',
      async () =>
        closes === 1 &&
        live.snapshot()?.broadcast.pausedReason === 'consent_revoked' &&
        !(await start()).ok &&
        opens === 1,
    )
    await stop()
    prefs.liveConsent = true
    await teste('an explicit authorized request can start again', async () => (await start()).ok)
    const password = await janela('password')
    await teste(
      'native password focus pauses Live',
      async () =>
        (await password.ver()) &&
        (await ate(
          () =>
            guard.health().secureInput &&
            live.snapshot()?.broadcast.pausedReason === 'secure_input',
        )),
    )
    await stop()
    await teste('stop leaves Live off', () => live.snapshot()?.broadcast.state === 'live_off')
    password.processo.kill()
    const plain = await ordinary.ver()
    if (!(await teste('ordinary target is seen again after switch', () => plain))) return

    const zone = {
      x: plain.windowFrame.x + 12,
      y: plain.windowFrame.y + 36,
      width: 150,
      height: 80,
    }
    await teste('native crop accepts the current ordinary target only in memory', async () => {
      const bytes = await png(plain, admits, zone)
      if (!bytes) return false
      bytes.fill(0)
      return true
    })
    const cover = await janela('cover')
    await teste('Live refuses old target when another window is in front', async () => {
      if (!(await cover.ver())) return false
      const bytes = await png(plain, admits, zone)
      bytes?.fill(0)
      return bytes === null
    })
    cover.processo.kill()
    if (!(await ordinary.ver())) return registro('restore form focus', 'falhou')

    guard.update({ ...scope, state: 'pointing', approval: null })
    guard.setHud({ windowId: hud.getNativeWindowHandle().readUInt32LE(0) })
    const aiming = await teste('native pointing guard can arm', () => guard.aim())
    if (aiming) {
      await teste('injected mouse click reaches the form but makes no pointing pick', async () => {
        if (!ordinary.entrada('click') || !(await ate(ordinary.click))) return false
        await sleep(450)
        return !gestures.includes('pick')
      })
    }
    guard.update({ ...scope, generation: 2, state: 'acting', approval: null })
    for (const [tipo, caso] of [
      ['hold', 'double Esc reported while synthetic mouse click is held'],
      ['drag', 'double Esc reported during a synthetic drag'],
    ]) {
      await teste(caso, async () => {
        const antes = events.filter((event) => event === 'escape').length
        return (
          ordinary.entrada(tipo) &&
          (await ate(() => events.filter((event) => event === 'escape').length > antes))
        )
      })
      await sleep(450)
    }
    const full = await janela('full')
    await teste('native look sees the full-screen-sized form', async () => {
      const frame = (await full.ver())?.windowFrame
      return (
        frame && frame.width > plain.windowFrame.width && frame.height > plain.windowFrame.height
      )
    })
  } finally {
    live?.dispose()
    guard.close()
    hud.destroy()
  }
}

app.setPath('userData', path.join(raiz, 'profile'))
app.on('window-all-closed', () => {})
await app.whenReady()
try {
  await executar()
} catch {
  registro('fixture or process startup', 'falhou')
} finally {
  for (const filho of filhos) filho.kill()
  guardar()
  app.exit(relatorio.casos.some((caso) => caso.estado === 'falhou') ? 1 : 0)
}
