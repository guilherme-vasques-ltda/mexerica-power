import assert from 'node:assert/strict'
import { spawnSync, spawn } from 'node:child_process'
import { writeFileSync, renameSync, appendFileSync, existsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startStack } from './stack.ts'
import { signIn, fromScratch } from './desktop-sign-in.ts'
import { freePorts, stopAll, until } from './processes.ts'
import { openRemote, appDevice, openBar, type } from './skyberga-requests/app.mjs'

const [out, input, fixture] = process.argv.slice(2)
const clockFile = input + '.clock'
const clockOnly = process.argv.includes('--clock-only')
const offsetClock = (offset) => {
  writeFileSync(clockFile + '.new', String(offset))
  renameSync(clockFile + '.new', clockFile)
}
offsetClock(0)
const started = spawn(join(fixture, 'Contents/MacOS/Fixture'), [input], { stdio: 'ignore' })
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
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        ...opts,
        ...(clockOnly && { WATCH_PROOF_CLOCK_FILE: clockFile }),
      },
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
        if (row.startsWith('Watch trace:')) console.log(row)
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
const emit = (row) => appendFileSync(join(out, 'results.jsonl'), JSON.stringify(row) + '\n')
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
  await until('background mode', async () => {
    const result = await panel.evaluate(`(async () => {
      const session = window.mexericaSkyberga.session
      const current = await session.getSnapshot()
      if (current?.mode === 'background') return { ok: true }
      if (!current) return null
      const { sessionId, generation } = current
      return session.command({ type: 'setMode', mode: 'background', sessionId, generation })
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
  if (clockOnly) {
    await replace({ slot: 0, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”')
    writeFileSync(clockFile + '.hold', '1')
    await replace({ slot: 0, text: 'Exportação concluída' })
    await until(
      'changed text is waiting in an in-flight reading',
      async () => existsSync(clockFile + '.reading'),
      10_000,
    )
    offsetClock(120_000)
    unlinkSync(clockFile + '.hold')
    await until(
      'watch pauses on a clock jump',
      async () => (await frame())?.phase === 'sleep',
      10_000,
    )
    await until(
      'paused card shows resume and stop',
      async () =>
        panel.evaluate(`(() => {
      const paused = document.querySelector('section[aria-label="Vigia pausada enquanto o Mac dormia"]')
      const resume = paused?.querySelector('[data-watch-resume]')
      const stop = paused?.querySelector('[data-watch-stop]')
      return Boolean(resume?.getClientRects().length && resume.textContent === 'Retomar' && stop?.getClientRects().length)
    })()`),
      7000,
    )
    await shot('repouso-simulado.png')
    await sleep(6200)
    assert.equal((await frame())?.phase, 'sleep')
    await panel.evaluate(`document.querySelector('[data-watch-resume]').click()`)
    await until(
      'resume restarts reading',
      async () => (await frame())?.phase === 'watching',
      10_000,
    )
    await sleep(6200)
    assert.equal((await frame())?.phase, 'watching')
    await replace({ slot: 0, text: 'Preparando' })
    await sleep(6200)
    await replace({ slot: 0, text: 'Exportação concluída' })
    await until(
      'only new post-resume text alerts',
      async () => (await frame())?.phase === 'found',
      14_000,
    )
    emit({
      case: 'simulated-clock-jump-during-read',
      bothClocks: true,
      paused: true,
      resume: true,
      missedTextDidNotAlert: true,
      rereadDidAlert: true,
    })
    await stop()
    await replace({ slot: 0, text: 'Preparando', front: true })
    await choose('Me avise quando aparecer “Exportação concluída”')
    offsetClock(240_000)
    await until('watch pauses again', async () => (await frame())?.phase === 'sleep', 10_000)
    await panel.evaluate(
      `document.querySelector('section[aria-label="Vigia pausada enquanto o Mac dormia"] [data-watch-stop]').click()`,
    )
    await until(
      'stop while the watch is paused',
      async () => (await frame())?.phase === 'stopped',
      10_000,
    )
    emit({ case: 'stop-after-clock-jump', passed: true })
  } else {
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
  if (!clockOnly) {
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
      await replace({ slot: 0, text })
      let found = true
      try {
        await until('semantic watch alert', async () => (await frame())?.phase === 'found', 12_000)
      } catch {
        found = false
      }
      emit({ case: 'semantic-display-only', expected: true, found })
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
  }
} finally {
  started.kill()
  desktop?.kill()
  await browser?.close().catch(() => {})
  await stopAll()
}
