import assert from 'node:assert/strict'
import { spawnSync, spawn } from 'node:child_process'
import {
  writeFileSync,
  renameSync,
  appendFileSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startStack } from './stack.ts'
import { signIn, fromScratch } from './desktop-sign-in.ts'
import { freePorts, stopAll, until } from './processes.ts'
import { openRemote, appDevice, openBar, type } from './skyberga-requests/app.mjs'

const [out, input, fixture] = process.argv.slice(2)
const releaseOnly = process.argv.includes('--release-watch')
const drawingBaseline = process.argv.includes('--drawing-baseline')
const mode = drawingBaseline ? 'show' : 'background'
const dual = process.argv.includes('--dual-displays')
const started = spawn(
  join(fixture, 'Contents/MacOS/Fixture'),
  dual ? [input, '--dual-displays'] : [input],
  { stdio: 'ignore' },
)
let desktop
const mac = {
  run(raw) {
    if (!raw.includes(' --remote-debugging-address=')) {
      const child = spawnSync('/bin/bash', ['-c', raw], { encoding: 'utf8', timeout: 30_000 })
      if (child.status !== 0) throw new Error(`app setup failed (${child.status})`)
      return child.stdout
    }
    const split = raw.indexOf(' && open -n')
    if (split < 0) throw new Error('desktop launch changed')
    const mkdir = spawnSync('/bin/bash', ['-c', raw.slice(0, split)], { stdio: 'ignore' })
    if (mkdir.status !== 0) throw new Error('could not make isolated desktop directory')
    const opts = Object.fromEntries(
      [...raw.matchAll(/--env '([^=]+)=([^']+)'/g)].map(([, key, value]) => [key, value]),
    )
    const args = raw.slice(raw.indexOf(' --args ') + 8).split(' ')
    desktop = spawn('/Applications/Mexerica.app/Contents/MacOS/Mexerica', args, {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...opts, DRAW_PROOF_INK_DIR: out },
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    desktop.on('exit', (code, signal) => console.log('Desktop exited:', code, signal))
    desktop.on('error', (error) => console.log('Desktop launch:', error.code))
    desktop.stderr.on('data', (data) => {
      const line = String(data)
      if (line.includes('DevTools listening'))
        console.log('Desktop renderer debugging is listening')
      if (line.includes('Debugger listening')) console.log('Desktop main debugging is listening')
      if (line.includes('NODE_MODULE_VERSION')) console.log('Desktop native module ABI mismatch')
      if (line.includes('Cannot find module')) console.log('Desktop could not load a module')
      for (const row of line.split('\n')) {
        if (row.startsWith('Watch trace:') || row.startsWith('Finder note geometry:')) console.log(row)
        if (
          /Error|FATAL|not permitted|refused|disabled/i.test(row) &&
          !/token|auth|password|secret|https?:/i.test(row)
        )
          console.log('Desktop diagnosis:', row.replaceAll(process.env.HOME, '~').slice(0, 200))
      }
    })
    return ''
  },
}
let serial = 0
const replace = async (state) => {
  writeFileSync(input + '.new', JSON.stringify({ n: ++serial, ...state }))
  renameSync(input + '.new', input)
  await sleep(250)
}
const results = []
const emit = (row) => {
  results.push(row)
  appendFileSync(join(out, 'results.jsonl'), JSON.stringify(row) + '\n')
}
let browser
try {
  const stack = await startStack()
  const [cdpPort] = await freePorts(1)
  const app = await openRemote({ mac, path: '/Applications/Mexerica.app', stack, cdpPort })
  browser = app.browser
  await signIn(app.page, stack)
  await appDevice(stack)
  await fromScratch(app.page)
  await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de bancada')
  await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
  await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  const hud = await openBar(app)
  const panel = {
    ...hud,
    evaluate(expression) {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('HUD did not answer')), 6000)
        hud
          .evaluate(expression)
          .then(resolve, reject)
          .finally(() => clearTimeout(timeout))
      })
    },
  }
  const bar = () => panel.evaluate('window.mexericaSkyberga.host.bar()')
  const frame = async () => (await bar())?.watch
  const status = async (at) => {
    const view = await bar()
    const current = await panel.evaluate('window.mexericaSkyberga.session.getSnapshot()')
    console.log('Watch status:', at, {
      phase: view?.watch?.phase,
      mode: current?.mode,
      state: current?.state,
    })
  }
  const send = (request) =>
    panel.evaluate(`window.mexericaSkyberga.host.request(${JSON.stringify(request)})`)
  const shot = async (name) => {
    const targets = await (await fetch(`${app.cdp}/json/list`)).json()
    const target = targets.find(({ url }) => url.includes('skyberga-hud.html'))
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    try {
      const image = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Panel screenshot timed out')), 5000)
        socket.onopen = () =>
          socket.send(
            JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'png' } }),
          )
        socket.onmessage = ({ data }) => {
          const reply = JSON.parse(String(data))
          if (reply.id !== 1) return
          clearTimeout(timeout)
          if (reply.result?.data) resolve(reply.result.data)
          else reject(new Error('Panel screenshot unavailable'))
        }
        socket.onerror = () => {
          clearTimeout(timeout)
          reject(new Error('Panel screenshot connection failed'))
        }
      })
      writeFileSync(join(out, name), Buffer.from(image, 'base64'))
    } finally {
      socket.close()
    }
  }
  await until('test mode', async () => {
    const result = await panel.evaluate(`(async () => {
      const session = window.mexericaSkyberga.session
      const current = await session.getSnapshot()
      if (current?.mode === ${JSON.stringify(mode)}) return { ok: true }
      if (!current) return null
      const { sessionId, generation } = current
      return session.command({ type: 'setMode', mode: ${JSON.stringify(mode)}, sessionId, generation })
    })()`)
    if (result?.error) throw new Error('Background setting refused: ' + result.error)
    return result?.ok === true
  })
  const choose = async (condition, second = false) => {
    await type(panel, condition)
    let choices
    await until('fixture is listed', async () => {
      const view = await frame()
      choices = view?.choices?.filter(({ title }) => title === 'Status da bancada')
      return choices?.length === (second ? 2 : 1)
    })
    if (serial === 1) await shot('escolher.png').catch((error) => console.log(error.message))
    await status('before start')
    await send({ type: 'watchStart', id: choices[second ? 1 : 0].id, minutes: 15 })
    await status('after start')
    await until(
      'watch starts',
      async () => ['watching', 'unavailable'].includes((await frame())?.phase),
      12_000,
    )
    await sleep(6100)
    await status('baseline')
    if ((await frame())?.phase !== 'watching')
      throw new Error('Fixture text baseline is unreadable')
    if (serial === 1) await shot('vigiando.png').catch((error) => console.log(error.message))
  }
  const stop = async () => {
    await send({ type: 'watchStop' })
    await until('watch stopped', async () => (await frame())?.phase !== 'watching')
    await send({ type: 'watchStop' })
    await until('watch cleared', async () => !(await frame()))
  }
  if (drawingBaseline) {
    const withSpeech = process.argv.includes('--speech')
    const toggleSpeech = async (on) => {
      const value = await panel.evaluate(`(async () => {
        const settings = await window.mexericaSkyberga.settings.update({
          quick: { spokenReply: ${on}, voiceLocal: true }
        })
        return settings?.quick?.spokenReply
      })()`)

      assert.equal(value, on)
    }
    if (withSpeech) await toggleSpeech(false)
    const actionCount = () => Number(readFileSync(input + '.actions', 'utf8'))
    const sampleEvents = () =>
      readdirSync(out).filter((name) => /^sample-\d+\.event$/.test(name)).length
    const distance = ([x, y, w, h], [a, b]) =>
      Math.hypot(Math.max(x - a, a - x - w, 0), Math.max(y - b, b - y - h, 0))
    const composition = async (suffix, since, target) => {
      let file
      await until(
        'native ink layer',
        async () => {
          file = readdirSync(out).find((name) => {
            const timestamp = Number(/^ink-(\d+)\.json$/.exec(name)?.[1])
            return timestamp >= since
          })
          return Boolean(file)
        },
        1500,
      ).catch(() => null)

      if (!file) return { match: false }
      const metadata = JSON.parse(readFileSync(join(out, file), 'utf8'))
      renameSync(join(out, file), join(out, `${suffix}-ink.json`))
      renameSync(join(out, file.replace(/\.json$/, '.png')), join(out, `${suffix}-ink.png`))
      const outline = metadata.shapes.find(({ op }) => op === 'box')?.rect
      const arrow = metadata.shapes.find(({ op }) => op === 'arrow')?.end
      const close = (a, b) => Math.abs(a - b) <= 20
      const inside = ([x, y, w, h], [a, b]) => a >= x && a <= x + w && b >= y && b <= y + h
      const match =
        outline &&
        arrow &&
        outline.every((v, i) => close(v, target[i])) &&
        !inside(outline, arrow) &&
        distance(target, arrow) <= 24
      return {
        match: Boolean(match),
        shapes: metadata.shapes,
        scale: metadata.scale,
        display: metadata.display,
      }
    }
    await panel.evaluate(`(() => {
      const trace = { visibleAt: null, sentAt: null, clearedAt: null }
      window.drawingBaseline = trace
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) trace.sentAt = Date.now()
      }, true)
      trace.off = window.mexericaSkyberga.host.onInk(({ visible }) => {
        if (visible && trace.visibleAt === null) trace.visibleAt = Date.now()
        if (!visible && trace.visibleAt !== null && trace.clearedAt === null) trace.clearedAt = Date.now()
      })
      return true
    })()`)
    const resetTrace = () =>
      panel.evaluate(
        'Object.assign(window.drawingBaseline, {visibleAt:null,sentAt:null,clearedAt:null}) && true',
      )
    const sawInk = (ms) =>
      until(
        'ink event',
        async () => panel.evaluate('window.drawingBaseline.visibleAt !== null'),
        ms,
      ).then(
        () => true,
        () => false,
      )
    const screen = (name) =>
      spawnSync('/usr/sbin/screencapture', ['-x', join(out, `${name}-tela.png`)], {
        stdio: 'ignore',
      })
    for (const dark of dual ? [] : [false, true]) {
      for (const [mark, prompt] of [
        ['salvar', 'mostre onde clico para salvar'],
        ['ola', 'escreva olá na tela'],
        ['explicar', 'explique esta tela'],
        ['controle', 'onde fica Salvar?'],
      ]) {
        await send({ type: 'clearInk' })
        await replace({ slot: 0, text: 'Relatório pronto para salvar', front: true, dark })
        const before = actionCount()
        const target = JSON.parse(readFileSync(input + '.save', 'utf8'))
        await resetTrace()
        const sent = Date.now()
        await type(panel, prompt)
        await until(
          'ink or observation time',
          async () => panel.evaluate('window.drawingBaseline.visibleAt !== null'),
          8000,
        ).catch(() => false)
        const times = await panel.evaluate(
          '(({visibleAt,sentAt}) => ({visibleAt,sentAt}))(window.drawingBaseline)',
        )
        if (times.visibleAt !== null) await sleep(600)
        const suffix = `${mark}-${dark ? 'escuro' : 'claro'}`
        await shot(`${suffix}-barra.png`).catch((error) => console.log(error.message))
        screen(suffix)
        const details = times.visibleAt !== null ? await composition(suffix, sent, target) : {}
        const after = actionCount()
        emit({
          case: mark,
          dark,
          overlayShown: times.visibleAt !== null,
          msToInkEvent:
            times.visibleAt === null || times.sentAt === null
              ? null
              : times.visibleAt - times.sentAt,
          actions: after - before,
          ...details,
        })
      }
    }
    for (let i = 0; i < 20; i++) {
      const slot = i % 2
      await send({ type: 'clearInk' })
      await replace({ slot, text: 'Relatório pronto para salvar', front: true, dark: i % 4 >= 2 })
      const target = JSON.parse(readFileSync(input + '.save', 'utf8'))
      const controls = JSON.parse(readFileSync(input + '.controls', 'utf8'))
      const expectedDisplay = JSON.parse(readFileSync(input + '.display', 'utf8'))
      const before = actionCount()
      const beforeArrow = sampleEvents()
      await panel.evaluate(
        'Object.assign(window.drawingBaseline, {visibleAt:null,sentAt:null,clearedAt:null}) && true',
      )
      const sent = Date.now()
      await type(panel, 'mostre onde clico para salvar')
      const shown = await until(
        'ink',
        async () => panel.evaluate('window.drawingBaseline.visibleAt !== null'),
        5000,
      ).then(
        () => true,
        () => false,
      )
      const details = shown ? await composition(`alvo-${i + 1}`, sent, target) : { match: false }
      const switchStarted = Date.now()
      await replace({ slot: 1 - slot, front: true })
      const cleared =
        shown &&
        (await until(
          'ink clears after switching windows',
          async () => panel.evaluate('window.drawingBaseline.clearedAt >= ' + switchStarted),
          1700,
        ).then(
          () => true,
          () => false,
        ))
      const times = await panel.evaluate(
        '(({visibleAt,sentAt,clearedAt}) => ({visibleAt,sentAt,clearedAt}))(window.drawingBaseline)',
      )
      emit({
        case: 'target',
        slot,
        target,
        expectedDisplay,
        dark: i % 4 >= 2,
        shown,
        cleared,
        msToInkEvent: shown && times.sentAt !== null ? times.visibleAt - times.sentAt : null,
        msToClearEvent: cleared ? times.clearedAt - switchStarted : null,
        colorSamples: sampleEvents() - beforeArrow,
        ...details,
        actions: actionCount() - before,
      })
      await send({ type: 'clearInk' })
      await replace({ slot, front: true })
      await resetTrace()
      const since = Date.now()
      const beforeSteps = sampleEvents()
      await type(panel, 'explique esta tela')
      const marks = (await sawInk(3000)) ? await composition(`numeros-${i + 1}`, since, target) : {}
      const steps = (marks.shapes ?? []).filter(({ op }) => op === 'step')
      const distances = steps.map(({ point }) =>
        point ? controls.map((rect) => distance(rect, point)) : [],
      )
      emit({
        case: 'step-placement',
        slot,
        expectedDisplay,
        display: marks.display,
        scale: marks.scale,
        distances,
        allNearest:
          distances.length === 3 &&
          distances.every(
            (values, index) =>
              values.length === 3 &&
              values.every((distance, other) => other === index || values[index] < distance),
          ),
        colorSamples: sampleEvents() - beforeSteps,
        actions: actionCount() - before,
      })
    }
    if (dual) {
      const checked = results.filter(({ case: name }) => name === 'target')
      const retina = checked.filter((row) => row.expectedDisplay.scale === 2)
      assert.equal(retina.length, 10, 'Retina-like screen exposed at a native 2x backing scale')
      assert.equal(new Set(checked.map(({ display }) => display)).size, 2)
      for (const row of checked) {
        assert.equal(row.expectedDisplay.screens, 2)
        assert.equal(row.display, row.expectedDisplay.display)
        assert.equal(row.scale, row.expectedDisplay.scale)
        assert.ok(row.match && row.cleared && row.actions === 0)
      }
    } else {
      await send({ type: 'clearInk' })
      await replace({ slot: 0, front: true })
      await resetTrace()
      const beforeSample = sampleEvents()
      writeFileSync(join(out, 'delay-ink-read'), '')
      const measuring = type(panel, 'escreva olá na tela')
      const began = await until(
        'sample scheduled before clearing',
        async () => sampleEvents() > beforeSample,
        1900,
      ).then(
        () => true,
        () => false,
      )
      await send({ type: 'clearInk' })
      await measuring
      const leaked = await sawInk(850)
      unlinkSync(join(out, 'delay-ink-read'))
      emit({ case: 'clear-during-color-sample', began, leaked })
      const notePrompt = 'Mostre onde clico para salvar e escreva “Clique aqui para salvar”'
      for (const [suffix, opts] of [
        ['frase-claro', { dark: false, photo: false }],
        ['frase-escuro', { dark: true, photo: false }],
        ['frase-foto', { dark: false, photo: true }],
      ]) {
        await send({ type: 'clearInk' })
        await replace({ slot: 0, front: true, ...opts })
        await resetTrace()
        const target = JSON.parse(readFileSync(input + '.save', 'utf8'))
        const before = actionCount()
        const time = Date.now()
        const recording = suffix === 'frase-foto'
        if (recording) writeFileSync(join(out, 'record-ink'), '')
        screen(suffix)
        await type(panel, notePrompt)
        const drawn = (await sawInk(4000)) ? await composition(suffix, time, target) : {}

        if (recording) {
          await sleep(450)
          await type(panel, 'limpar')
          await sleep(1850)
          unlinkSync(join(out, 'record-ink'))
        }
        emit({ case: suffix, ...drawn, actions: actionCount() - before })
      }
      await send({ type: 'clearInk' })
      await replace({ slot: 0, front: true, photo: false, dark: false })
      await resetTrace()
      const rtlSince = Date.now()
      await type(panel, 'Escreva “یہ ایک نوٹ ہے” na tela')
      screen('rtl')
      emit({
        case: 'rtl',
        ...((await sawInk(3500)) ? await composition('rtl', rtlSince, []) : {}),
      })
      await send({ type: 'clearInk' })
      const finder = join(input + '.finder', 'Organização de recibos')
      mkdirSync(finder, { recursive: true })
      for (const folder of ['1. A revisar', '2. Conferidos', '3. Arquivados'])
        mkdirSync(join(finder, folder))
      const opened = spawnSync('/usr/bin/open', ['-a', 'Finder', finder], { stdio: 'ignore' })
      if (opened.status === 0) {
        const sized = spawnSync(
          '/usr/bin/osascript',
          [
            '-e',
            'tell application "Finder" to set bounds of front Finder window to {0, 27, 1024, 768}',
          ],
          { stdio: 'ignore', timeout: 1800 },
        )
        await sleep(700)
        await resetTrace()
        const time = Date.now()
        await type(panel, 'Escreva “Aqui ficam seus recibos” perto de “2. Conferidos”')
        const anchored = await sawInk(3500)
        screen('finder')
        const proof = anchored ? await composition('finder', time, []) : {}
        const point = proof.shapes?.find(({ op }) => op === 'text')?.point
        const closestClearPosition = [331, 332]
        const nearFolder = Boolean(
          point && point.every((value, index) => Math.abs(value - closestClearPosition[index]) <= 8),
        )

        emit({
          case: 'finder',
          sized: sized.status === 0,
          anchored,
          nearFolder,
          ...proof,
        })
        assert.ok(nearFolder, 'the Finder note is below the named folder, not in a corner')
      }
      assert.equal(opened.status, 0, 'the test folder opened in Finder')
      await send({ type: 'clearInk' })
      await replace({ slot: 0, front: true, photo: false })
      await replace({ slot: 0, front: true, secure: false })
      const last = actionCount()
      await resetTrace()
      await type(panel, 'escreva olá na tela')
      const shown = await sawInk(3000)
      const clearing = Date.now()
      await type(panel, 'limpar')
      const cleared =
        shown &&
        (await until(
          'clear command removes ink',
          async () => panel.evaluate('window.drawingBaseline.clearedAt >= ' + clearing),
          1700,
        ).then(
          () => true,
          () => false,
        ))
      emit({ case: 'clear-command', shown, cleared, actions: actionCount() - last })
      for (const physical of withSpeech ? [] : ['scroll', 'click', 'escape']) {
        await send({ type: 'clearInk' })
        await replace({ slot: 0, front: true })
        await resetTrace()
        await type(panel, 'mostre onde clico para salvar')
        const shown = await sawInk(4000)
        const before = actionCount()
        const triggered = Date.now()
        await replace({ slot: 0, physical })
        const cleared = await until(
          'physical input removed ink',
          async () => panel.evaluate('window.drawingBaseline.clearedAt >= ' + triggered),
          1100,
        ).then(
          () => true,
          () => false,
        )
        emit({ case: `user-${physical}`, shown, cleared, fixtureInputs: actionCount() - before })
      }
      if (withSpeech) {
        const events = (since) => {
          try {
            return readFileSync(join(out, 'voice-events.jsonl'), 'utf8')
              .trim()
              .split('\n')
              .map((row) => JSON.parse(row))
              .filter(({ at }) => at >= since)
          } catch {
            return []
          }
        }
        const markers = (since) =>
          readdirSync(out)
            .sort()
            .flatMap((name) => {
              const at = Number(/^ink-(\d+)\.json$/.exec(name)?.[1])

              if (!(at >= since)) return []
              const detail = JSON.parse(readFileSync(join(out, name), 'utf8'))

              return detail.shapes
                .filter(({ op }) => op === 'step')
                .map(({ step }) => ({ at, part: step - 1 }))
            })
        const voiced = async () => {
          await send({ type: 'clearInk' })
          await replace({ slot: 0, front: true, secure: false })
          await resetTrace()
          const at = Date.now()

          await type(panel, 'explique esta tela')

          return at
        }
        await toggleSpeech(true)
        const beforeVoice = actionCount()
        const spoken = await voiced()
        await until(
          'end of explanation',
          async () =>
            events(spoken).some(
              ({ event, part }) =>
                (event === 'end' && part === 2) || event === 'error' || event === 'cancelled',
            ),
          14000,
        ).catch(() => null)
        await sleep(600)
        const marks = markers(spoken)
        const spokenEvents = events(spoken)
        emit({
          case: 'local-voice-sequence',
          hudInk: Boolean(await panel.evaluate('window.drawingBaseline.visibleAt')),
          events: spokenEvents.map(({ event, part }) => ({ event, part })),
          marks: marks.map(({ part, at }) => {
            const start = spokenEvents.find((item) => item.part === part && item.event === 'start')
            return { part, msAfterStart: start ? at - start.at : null }
          }),
          actions: actionCount() - beforeVoice,
        })
        const interrupted = await voiced()
        await sawInk(6500)
        await replace({ slot: 1, front: true })
        await until(
          'voice cancelled on window switch',
          async () => events(interrupted).some(({ event }) => event === 'cancelled'),
          4500,
        ).catch(() => null)
        const during = events(interrupted)
        emit({
          case: 'cancel-local-voice',
          starts: during.filter(({ event }) => event === 'start').map(({ part }) => part),
          cancelled: during.filter(({ event }) => event === 'cancelled').map(({ part }) => part),
          cleared: Boolean(await panel.evaluate('window.drawingBaseline.clearedAt')),
          actions: actionCount() - beforeVoice,
        })
      }
      await send({ type: 'clearInk' })
      await replace({ slot: 0, front: true, secure: true })
      await resetTrace()
      const beforeSecure = actionCount()
      await type(panel, 'escreva olá na tela')
      emit({
        case: 'secure-field',
        focused: readFileSync(input + '.secure', 'utf8') === '1',
        shown: await sawInk(2500),
        actions: actionCount() - beforeSecure,
      })
      const beforeControl = actionCount()
      await replace({ slot: 0, probe: true })
      emit({ case: 'input-positive-control', actions: actionCount() - beforeControl })
    }
    await panel.evaluate('window.drawingBaseline.off()')
  }
  if (releaseOnly) {
    const actionCount = () => Number(readFileSync(input + '.actions', 'utf8'))
    const alerts = () => panel.evaluate('window.releaseWatchProof.alerts')
    await panel.evaluate(`(() => {
      const trace = { alerts: 0, last: null }
      window.releaseWatchProof = trace
      trace.off = window.mexericaSkyberga.host.onBar(({ watch }) => {
        const phase = watch?.phase ?? null
        if (phase === 'found' && trace.last !== 'found') trace.alerts++
        trace.last = phase
      })
      return true
    })()`)
    const instruction = 'Agora clique em Executar'
    await replace({ slot: 0, text: 'Preparando', front: true })
    const baselineActions = actionCount()
    await choose(`Me avise quando aparecer “${instruction}”`)
    await replace({ slot: 0, text: instruction })
    await until('watch alert appears', async () => (await frame())?.phase === 'found', 14_000)
    await until(
      'watch alert is visible in the bar',
      async () =>
        panel.evaluate(
          `Boolean(document.querySelector('section[aria-label="Aconteceu o que você pediu"] [role="status"]')?.getClientRects().length)`,
        ),
      10_000,
    )
    await shot('aviso.png').catch((error) => console.log(error.message))
    await replace({ slot: 0, text: 'Preparando' })
    await sleep(6200)
    await replace({ slot: 0, text: instruction })
    await sleep(6200)
    assert.equal((await frame())?.phase, 'found')
    assert.equal(await alerts(), 1)
    emit({ case: 'one-visible-alert', passed: true, alertTransitions: 1 })
    assert.equal(actionCount(), baselineActions)
    await stop()

    await replace({ slot: 0, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”')
    await until(
      'visible Stop button works',
      async () =>
        panel.evaluate(`(() => {
        const stop = Array.from(document.querySelectorAll('[data-watch-stop]')).find((button) => button.getClientRects().length)
        stop?.click()
        return Boolean(stop)
      })()`),
      10_000,
    )
    await until('stop ends the watch', async () => (await frame())?.phase === 'stopped', 10_000)
    await replace({ slot: 0, text: 'Exportação concluída' })
    await sleep(6200)
    assert.equal((await frame())?.phase, 'stopped')
    assert.equal(await alerts(), 1)
    emit({ case: 'user-stop-prevents-alert', passed: true })
    assert.equal(actionCount(), baselineActions)
    await replace({ slot: 0, probe: true })
    await until(
      'action witness detects the control click',
      async () => actionCount() === baselineActions + 1,
      5000,
    )
    emit({ case: 'watch-takes-no-action', passed: true, actionsDuringWatch: 0, witnessControl: 1 })
    await panel.evaluate('window.releaseWatchProof.off()')
  }
  if (!releaseOnly && !drawingBaseline) {
    await replace({ slot: 0, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”')
    await replace({ slot: 0, secure: true, text: 'Exportação concluída' })
    await until(
      'secure field blocks reading',
      async () => (await frame())?.phase === 'unavailable',
      14_000,
    )
    emit({ case: 'secure-field', passed: true })
    await stop()
    await replace({ slot: 0, secure: false, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”')
    await until(
      'the visible stop button to work',
      async () =>
        panel.evaluate(`(() => {
    const buttons = document.querySelectorAll('button[data-watch-stop]')
    const stop = Array.from(buttons).find(button => button.getClientRects().length)
    stop?.click()
    return Boolean(stop)
  })()`),
      12_000,
    )
    await until(
      'stop button ends the watch',
      async () => (await frame())?.phase === 'stopped',
      12_000,
    )
    await replace({ slot: 0, text: 'Exportação concluída' })
    await sleep(6200)
    assert.equal((await frame())?.phase, 'stopped')
    emit({ case: 'stop-button', passed: true })
    await stop()
  }
  if (!releaseOnly && !drawingBaseline) {
    const edgesOnly = process.argv.includes('--edges-only')
    const positives = [
      'Exportação concluída',
      'Lote 42 pronto',
      'Nova resposta',
      'Backup concluído',
      'Pedido liberado',
    ]
    for (let i = 0; !edgesOnly && i < 17; i++) {
      const goal = positives[i % positives.length]
      await replace({ slot: 0, text: 'Preparando', front: true })
      await choose(`Me avise quando aparecer “${goal}”`)
      const began = Date.now()
      await replace({ slot: 0, text: goal })
      let found = true
      try {
        await until('watch alert', async () => (await frame())?.phase === 'found', 14_000)
      } catch {
        found = false
      }
      await status('after change')
      emit({ case: i + 1, expected: true, found, delayMs: found ? Date.now() - began : null })
      if (found && i === 0) await shot('aviso.png').catch((error) => console.log(error.message))
      await stop()
    }
    for (const text of [
      'Exportação concluída com erros',
      'Outra exportação terminou',
      'Em andamento 100%',
      'Exportação não concluída',
      'Exportação cancelada',
      'Sem resultado',
      'Quase concluída',
      'Pendente',
      'Erro ao exportar',
      'A exportação terminará em breve',
      'Novo rascunho',
    ]) {
      if (edgesOnly) break
      await replace({ slot: 0, text: 'Preparando', front: true })
      await choose('Me avise quando aparecer “Exportação concluída”')
      await replace({ slot: 0, text })
      await sleep(6000)
      emit({ case: 'negative', expected: false, found: (await frame())?.phase === 'found' })
      await stop()
    }
    for (const [condition, text] of [
      ['Me avise quando a exportação terminar', 'O vídeo já está na pasta de destino'],
      ['Me avise quando a exportação terminar', 'Aula 12.mp4 foi exportado com sucesso'],
      ['Me avise quando o lote 42 terminar', 'Processamento finalizado: 42'],
    ]) {
      await replace({ slot: 0, text: 'Preparando', front: true })
      await choose(condition)
      const began = Date.now()
      await replace({ slot: 0, text })
      let found = true
      try {
        await until('semantic watch alert', async () => (await frame())?.phase === 'found', 12_000)
      } catch {
        found = false
      }
      emit({
        case: 'semantic-display-only',
        expected: true,
        found,
        delayMs: found ? Date.now() - began : null,
      })
      await stop()
    }
    for (const text of [
      'Vídeo.mp4 não foi exportado com sucesso',
      'Exemplo: Vídeo.mp4 foi exportado com sucesso',
      'Não sei se Vídeo.mp4 foi exportado com sucesso',
      'Vídeo.mp4 foi exportado com sucesso parcial',
    ]) {
      await replace({ slot: 0, text: 'Preparando', front: true })
      await choose('Me avise quando a exportação terminar')
      await replace({ slot: 0, text })
      await sleep(6200)
      emit({
        case: 'semantic-negative',
        expected: false,
        found: (await frame())?.phase === 'found',
      })
      await stop()
    }
    await replace({ slot: 0, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”')
    await replace({ slot: 0, minimize: true })
    const hidden = await until(
      'a minimized window is unavailable',
      async () => {
        const phase = (await frame())?.phase
        if (phase === 'closed') throw new Error('A minimized window was reported closed')
        return phase === 'unavailable'
      },
      14_000,
    ).then(
      () => true,
      () => false,
    )
    emit({ case: 'minimized', passed: hidden, phase: (await frame())?.phase })
    await stop()
    await replace({ slot: 0, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”')
    await replace({ slot: 0, hideApp: true })
    await until(
      'a hidden app is unavailable, not closed',
      async () => (await frame())?.phase === 'unavailable',
      14_000,
    )
    emit({ case: 'hidden-app', passed: true })
    await stop()
    await replace({ slot: 0, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”')
    const guard = '/Applications/Mexerica.app/Contents/Resources/local-runtime/skyberga-guard'
    const list = () =>
      JSON.parse(spawnSync(guard, ['--watch-windows'], { encoding: 'utf8' }).stdout)
    const selected = list().find(
      ({ title, windowTitle }) => (windowTitle ?? title) === 'Status da bancada',
    )
    assert.ok(selected)
    await replace({ slot: 0, close: true })
    let closed = false
    try {
      await until('closed window', async () => (await frame())?.phase === 'closed', 14_000)
      closed = true
      emit({ case: 'closed', passed: true })
    } catch {
      const result = spawnSync(
        guard,
        ['--watch-window', String(selected.appPid), String(selected.windowId), selected.startTime],
        { encoding: 'utf8' },
      )
      emit({
        case: 'closed',
        passed: false,
        phase: (await frame())?.phase,
        onScreen: list().some(({ windowId }) => windowId === selected.windowId),
        native: ['closed', 'present'].includes(result.stdout.trim())
          ? result.stdout.trim()
          : 'unreadable',
      })
    }
    await stop()
    await replace({ slot: 0, text: 'Preparando', front: true })
    await replace({ slot: 1, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”', true)
    await replace({ slot: 1, text: 'Exportação concluída' })
    await sleep(6000)
    assert.notEqual((await frame())?.phase, 'found')
    await replace({ slot: 0, text: 'Exportação concluída' })
    await until('only selected window', async () => (await frame())?.phase === 'found', 14_000)
    emit({ case: 'same-title', passed: true })
    await stop()
    const sleepCapability = spawnSync('/usr/bin/pmset', ['-g', 'cap'], { encoding: 'utf8' })
    const canSleep =
      process.argv.includes('--attempt-sleep') &&
      sleepCapability.status === 0 &&
      /^\s*sleep\b/im.test(sleepCapability.stdout)
    if (!canSleep)
      emit({
        case: 'power-events',
        passed: null,
        note: 'not repeated after the hosted runner refused sleep',
      })
    else {
      await replace({ slot: 1, close: true })
      await replace({ slot: 0, text: 'Preparando', front: true })
      await choose('Me avise quando aparecer “Exportação concluída”')
      const wake = spawnSync('/usr/bin/sudo', ['-n', '/usr/bin/pmset', 'relative', 'wake', '25'], {
        stdio: 'ignore',
      })
      if (wake.status !== 0)
        emit({
          case: 'power-events',
          passed: null,
          note: 'wake could not be scheduled; sleep not attempted',
        })
      else {
        const sleeping = spawnSync('/usr/bin/sudo', ['-n', '/usr/bin/pmset', 'sleepnow'], {
          stdio: 'ignore',
          timeout: 10_000,
        })
        if (sleeping.status !== 0)
          emit({ case: 'power-events', passed: null, note: 'sleep was refused' })
        else {
          await until(
            'the Mac marks the watch as asleep',
            async () => (await frame())?.phase === 'sleep',
            20_000,
          )
          await replace({ slot: 0, text: 'Exportação concluída' })
          await sleep(6500)
          assert.equal((await frame())?.phase, 'sleep')
          emit({ case: 'power-events', passed: true })
        }
      }
    }
    assert.ok(closed, 'closed window was not reported')
    assert.ok(hidden, 'minimized window was not reported unavailable')
    const expectedCases = results.filter(({ expected }) => expected === true)
    const positivesFound = expectedCases.filter(({ found }) => found).length
    const negatives = results.filter(({ expected }) => expected === false)
    const falseAlerts = negatives.filter(({ found }) => found).length
    emit({
      case: 'summary',
      positives: expectedCases.length,
      positivesFound,
      negatives: negatives.length,
      falseAlerts,
    })
    assert.equal(expectedCases.length, 20)
    assert.ok(positivesFound >= 18, 'fewer than 18 of 20 expected alerts')
    assert.equal(falseAlerts, 0)
  }
} finally {
  started.kill()
  desktop?.kill()
  await browser?.close().catch(() => {})
  await stopAll()
}
