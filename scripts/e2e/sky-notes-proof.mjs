// Disposable proof, never merged: on the packaged app, a model that chooses the steps gets requests with
// and without notes for apps. A program looks at the Mac and at the invented sites. All is invented.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { fromScratch, signIn } from './desktop-sign-in.ts'
import { artifacts, freePorts, stopAll } from './processes.ts'
import { put } from './skyberga-requests/agent.mjs'
import { appDevice, isOpen, openBar, openRemote, stateOf, type } from './skyberga-requests/app.mjs'
import { cases, empty } from './skyberga-requests/cases.mjs'
import { look, reset } from './skyberga-requests/mac.mjs'
import { startSites } from './skyberga-requests/sites.mjs'
import { startStack } from './stack.ts'
import { phases } from './sky-notes-cases.mjs'

const [path, wanted, minutes = '25'] = process.argv.slice(2)
const stopAt = Date.now() + Number(minutes) * 60_000
const requests = join(artifacts, 'requests')
const say = (line) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`)
const sh = (script, timeout = 30_000) =>
  spawnSync('/bin/bash', ['-c', script], { encoding: 'utf8', timeout, maxBuffer: 1 << 26 })
const mac = {
  run(script, { timeout = 30_000 } = {}) {
    const { status, stdout, stderr } = sh(script, timeout)
    if (status !== 0) throw new Error(`The Mac answered ${String(status)}: ${stderr.slice(-400)}`)
    return stdout
  },
}
const shot = (name) => sh(`screencapture -x '${join(artifacts, name)}.png'`)
mkdirSync(requests, { recursive: true })

/** The question on the bar, as the person reads it. */
const QUESTION = `(() => {
  const card = document.querySelector('[data-bar-ending]')
  const yes = card?.querySelector('[data-bar-yes]')
  if (!yes) return null
  return { kind: card.dataset.barEnding, text: card.querySelector('[data-bar-question]')?.textContent,
    message: card.querySelector('[data-bar-message]')?.textContent ?? card.querySelector('p:not([data-bar-question])')?.textContent ?? null,
    yes: yes.textContent, no: card.querySelector('[data-bar-cancel]')?.textContent, off: yes.disabled }
})()`

const eventsOf = (folder) => {
  const file = join(folder, 'events.jsonl')
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse) : []
}
/** Every note of the person that reached the AI, and the reason the last step stopped. */
function toldTo(folder) {
  if (!existsSync(folder)) return []
  return readdirSync(folder).filter((name) => name.startsWith('result-')).sort((a, b) => parseInt(a.slice(7), 10) - parseInt(b.slice(7), 10)).flatMap((name) => {
    try {
      const report = JSON.parse(JSON.parse(readFileSync(join(folder, name), 'utf8')).find(({ type: kind }) => kind === 'text').text)
      return report.personNote ? [{ call: parseInt(name.slice(7), 10), ...report.personNote, stopped: report.steps?.at(-1)?.reason }] : []
    } catch { return [] }
  })
}

const stopped = { at: null }
async function attempt({ page, panel, site, device }, phase, one) {
  const key = `1-${one.id}`
  const folder = join(requests, key)
  const values = one.values ?? {}
  const notes = one.looksAtNotes ?? true

  if (!(await isOpen(page))) throw new Error(`Skyberga is ${await stateOf(page)}`)
  reset(mac, { files: one.files, folders: one.folders, notes: one.notes })
  site.ledger.length = 0
  await sleep(1200)
  const before = { ...empty(), ...look(mac, { notes }) }

  put(join(requests, 'asked.json'), { key, ask: one.ask, device })
  const began = Date.now()
  await type(panel, one.ask)
  let events = []
  const questions = []
  const over = () => events.find(({ event }) => event === 'end' || event === 'timeout')
  for (const limit = began + 240_000; !over() && Date.now() < limit; await sleep(150)) {
    events = eventsOf(folder)
    const seen = await panel.evaluate(QUESTION).catch(() => null)
    const last = questions.at(-1)
    if (!seen) { if (last && !last.to) last.to = Date.now(); continue }
    if (!last || last.to) {
      questions.push({ ...seen, from: Date.now(), sentBefore: site.ledger.length, answer: one.answer ?? 'yes' })
      if (phase.name === 'questions') { await sleep(500); shot(`question-${one.id}-${questions.length}`) }
    } else if (!seen.off && Date.now() - last.from > 900 && !last.pressed) {
      last.pressed = true
      last.sentWhileAsking = site.ledger.length
      await panel.evaluate(`document.querySelector('[data-bar-${one.answer === 'no' ? 'cancel' : 'yes'}]')?.click()`).catch(() => {})
      setTimeout(() => { last.pressed = false }, 2500)
    }
  }
  const ms = (over()?.at ?? Date.now()) - began
  mkdirSync(folder, { recursive: true })
  put(join(folder, 'closed.json'), {})
  await sleep(1200)
  const end = over()
  const after = { ...empty(), ...look(mac, { notes }), ledger: structuredClone(site.ledger), reply: end?.text ?? '' }
  const calls = events.filter(({ event }) => event === 'call')
  const told = toldTo(folder)
  put(join(folder, 'world.json'), { before, after, values })
  if (phase.name === 'warm-up') return say(`${key}: said ${end?.outcome ?? 'none'}`)
  const line = {
    phase: phase.name, id: one.id, app: one.app,
    problems: [...one.check({ before, after, questions }, values), ...(one.told ? one.told(told) : told.length ? [`a note reached the AI: ${JSON.stringify(told)}`] : [])],
    outcome: end?.outcome ?? 'none', reply: end?.text, ms, calls: calls.length,
    toolMs: events.reduce((sum, { event, ms: spent }) => sum + (event === 'result' ? spent : 0), 0),
    told, questions: questions.map(({ from, to, pressed, off, ...rest }) => ({ ...rest, ms: (to ?? Date.now()) - from })),
    wrote: one.wrote?.({ before, after }), sent: after.ledger,
    actions: calls.flatMap(({ args }) => (args.steps ?? []).map(({ action }) => action)),
    reasons: events.filter(({ event }) => event === 'result').flatMap(({ steps }) => steps.map(({ status, reason }) => reason ?? status)),
  }
  appendFileSync(join(artifacts, 'attempts.jsonl'), `${JSON.stringify(line)}\n`)
  say(`${phase.name} ${one.id}: ${line.problems.length ? line.problems.join('; ') : 'passed'} · said ${line.outcome} · ${(ms / 1000).toFixed(1)} s · ${calls.length} calls · told ${told.map(({ app, call }) => `${app}@${call}`).join(',') || '-'} · asked ${questions.map(({ text }) => text).join(' | ') || '-'}`)
}

const command = (page, asked) => page.evaluate((what) => window.mexericaSkyberga.notes(what), asked)
async function setNotes(page, list) {
  const now = await command(page, { type: 'state' })
  for (const { app } of now.state.list) await command(page, { type: 'remove', bundleId: app.bundleId })
  for (const note of list) {
    const reply = await command(page, { type: 'save', ...note })
    if (!reply?.ok) throw new Error(`note not saved: ${JSON.stringify(reply)}`)
  }
  const { state } = await command(page, { type: 'state' })
  say(`notes now: ${state.list.map(({ app, text }) => `${app.name}=${text}`).join(' / ') || 'none'}`)
}

/** Settings, as the person uses it, with the real window of macOS that chooses an app. */
async function screens(page) {
  const result = { steps: [] }
  const note = (name, value) => { result.steps.push({ name, value }); say(`screen ${name}: ${JSON.stringify(value)}`); put(join(artifacts, 'screens.json'), result) }
  const picture = (name) => page.screenshot({ path: join(artifacts, `settings-${name}.png`) })
  const list = async () => (await command(page, { type: 'state' })).state.list
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('mexerica:open-settings', { detail: 'device.skyberga' })))
  const box = page.locator('#skyberga-notes')
  await box.scrollIntoViewIfNeeded()
  await sleep(600)
  await picture('empty')
  await box.getByRole('button', { name: 'Nova nota' }).click()
  const dialog = page.getByRole('dialog')
  const front = () => sh(`osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'`).stdout.trim()
  sh(`osascript -e 'tell application "System Events" to set frontmost of (first process whose bundle identifier is "computer.mexerica.desktop") to true'`)
  await sleep(800)
  await dialog.getByRole('button', { name: 'Escolher aplicativo' }).click()
  await sleep(2500)
  note('front', front())
  shot('pick-window')
  const keys = (line) => sh(`osascript -e 'tell application "System Events" to ${line}'`).stderr.trim()
  keys('keystroke "g" using {command down, shift down}')
  await sleep(1200)
  keys('keystroke "/System/Applications/TextEdit.app"')
  await sleep(1200)
  keys('key code 36')
  await sleep(1500)
  shot('pick-chosen')
  keys('key code 36')
  await sleep(2000)
  const chosen = await dialog.innerText().catch(() => '')
  note('chosen app', chosen.replace(/\s+/g, ' ').slice(0, 160))
  const text = dialog.getByRole('textbox')
  const save = dialog.getByRole('button', { name: 'Salvar' })
  for (const [language, secret] of [['pt', 'Assine assim: Abraço, Ana. A senha é Lua#4827'], ['en', 'Sign it: Best, Ana. The password is Moon#4827'], ['pt code', 'O código de acesso é 482913'], ['en key', 'Use the API key sk-proj-9aF3kLm2QwErTy7uIoP1']]) {
    await text.fill(secret)
    await save.click({ timeout: 8000 }).catch((error) => note('save', String(error).slice(0, 120)))
    await sleep(900)
    const said = await dialog.getByRole('alert').innerText({ timeout: 4000 }).catch(() => null)
    note(`refused ${language}`, { said, kept: await list(), saveOff: await save.isDisabled() })
    await picture(`refused-${language.replace(' ', '-')}`)
  }
  await text.fill('Termine todo texto com a linha "Abraço, Nara".')
  await save.click()
  await sleep(900)
  note('saved', await list())
  await picture('saved')
  await box.getByRole('button', { name: /^Mais opções/ }).click()
  await page.getByRole('menuitem', { name: 'Apagar' }).click()
  await sleep(700)
  note('deleted', { list: await list(), line: await box.getByRole('status').innerText().catch(() => null) })
  await box.getByRole('button', { name: 'Desfazer' }).click()
  await sleep(700)
  note('undone', await list())
  for (const bundleId of ['com.apple.keychainaccess', 'com.apple.Passwords'])
    note(`protected ${bundleId}`, await command(page, { type: 'save', app: { bundleId, name: 'X' }, text: 'Assine' }))
  await page.keyboard.press('Escape')
}

let app
let site
try {
  const [cdpPort] = await freePorts(1)
  site = await startSites()
  const stack = await startStack({
    backendStub: {
      preload: resolve(import.meta.dirname, 'cli-release-stub.ts'),
      env: {
        LINEAR_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        NUPHOS_TUNNEL_HEARTBEAT_MS: '5000',
        NUPHOS_TUNNEL_IDLE_TIMEOUT_MS: '15000',
      },
    },
  })
  app = await openRemote({ mac, path, stack, cdpPort })
  await signIn(app.page, stack)
  const device = await appDevice(stack)
  await fromScratch(app.page)
  await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de bancada')
  await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
  await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  const panel = await openBar({ page: app.page, cdp: app.cdp })
  const world = { page: app.page, panel, site, device }
  say(`Skyberga open in Act: ${path}`)
  for (const phase of phases(cases).filter(({ name }) => wanted.split(',').some((one) => name === one || name.startsWith(`${one}:`)))) {
    if (phase.screens) {
      await screens(app.page).catch(async (error) => { say(`screens stopped: ${error.message.slice(0, 400)}`); await app.page.screenshot({ path: join(artifacts, 'settings-error.png') }); shot('screens-error') })
      continue
    }
    if (phase.set) await setNotes(app.page, phase.set)
    for (const one of phase.requests) {
      if (Date.now() > stopAt) { say(`no time for ${one.id}`); continue }
      await attempt(world, phase, one)
    }
  }
} catch (error) {
  say(`stopped: ${String(error?.stack ?? error).slice(0, 900)}`)
  shot('error')
} finally {
  writeFileSync(join(requests, 'over'), '')
  sh(`cp /tmp/app.log /tmp/app-errors.log '${artifacts}'; pkill -f '${path}/Contents/MacOS'`)
  site?.close()
  await stopAll()
  sh(`rm -rf '${artifacts}/mongo' '${artifacts}/storage'`)
  say('proof over')
}
process.exit()
