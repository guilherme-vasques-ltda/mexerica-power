// Disposable proof, never merged: reads, selects and writes back one field of real apps with the
// helper alone, and times the reading.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

const { values } = parseArgs({ options: { saida: { type: 'string' }, rodadas: { type: 'string' } } })
const out = resolve(values.saida)
mkdirSync(out, { recursive: true })
if (process.env.PROVA_APP) {
  execFileSync('bash', [join(import.meta.dirname, 'montar.sh')], { stdio: 'inherit', env: { ...process.env, SAIDA: out } })
  process.exit()
}
const src = join(homedir(), 'src')
const sh = (cmd, args = [], timeout = 60_000) => spawnSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 1 << 26 })
mkdirSync(src, { recursive: true })
execFileSync('bash', ['-c', `cd ${src} && git init -q . && git fetch -q --depth 1 https://github.com/guilherme-vasques-ltda/mexerica-power.git "$GITHUB_SHA" && git checkout -q FETCH_HEAD`], { stdio: 'inherit' })
const bin = join(homedir(), 'bin')
mkdirSync(bin, { recursive: true })
for (const h of ['executor', 'guard'])
  execFileSync('xcrun', ['swiftc', '-O', '-target', 'arm64-apple-macosx14.0', join(src, `apps/desktop/local-runtime/skyberga-${h}.swift`), '-o', join(bin, h)], { stdio: 'inherit' })
console.log(execFileSync(join(bin, 'executor'), ['--self-test'], { encoding: 'utf8' }).trim())
const S = (f) => import(pathToFileURL(join(src, 'apps/desktop/electron/main/mexerica/skyberga', f)).href)
const { askField } = await S('field-reader.ts')
const { prepareNativeExecution } = await S('execution-adapter.ts')
const { changed } = await S('text-change.ts')
const { textFingerprint } = await S('step-draft.ts')
const exe = join(bin, 'executor')
const surface = () => {
  try {
    return JSON.parse(execFileSync(join(bin, 'guard'), ['--surface'], { encoding: 'utf8', timeout: 3000 }))
  } catch (error) {
    return { error: String(error).slice(0, 200) }
  }
}
const signal = () => AbortSignal.timeout(5000)
const before = 'Oi, Ana 👩‍👩‍👧. Até amanhã, José.'
const after = before.replace('Ana 👩‍👩‍👧', 'Bia 👩‍👩‍👦')
const page = (kind, text) => {
  const v = text.replaceAll('"', '&quot;')
  const field = {
    input: `<label>Nome <input id=f size=50 value="${v}"></label>`,
    textarea: `<label>Recado <textarea id=f rows=4 cols=50>${text}</textarea></label>`,
    rich: `<div id=f role=textbox aria-multiline=true aria-label=Corpo contenteditable style="border:1px solid;width:400px;min-height:60px">${text}</div>`,
    password: `<label>Acesso <input id=f type=password value="${v}"></label>`,
    shown: `<label>Senha <input id=f size=50 value="${v}"></label>`,
    byId: `<input id=f name=x aria-label=Valor value="${v}"><script>f.id='user_password'</script>`,
  }[kind]
  return `<meta charset=utf-8><title>${kind}</title><body style="font:16px sans-serif">${field}<script>addEventListener('load',()=>setTimeout(()=>document.querySelector('#f,#user_password').focus(),300))</script>`
}
const site = createServer((q, r) => {
  const u = new URL(q.url, 'http://x')
  r.setHeader('content-type', 'text/html; charset=utf-8')
  r.end(page(u.pathname.slice(1), u.searchParams.get('t') ?? ''))
})
await new Promise((done) => site.listen(0, '127.0.0.1', done))
const at = (kind, text) => `http://127.0.0.1:${site.address().port}/${kind}?t=${encodeURIComponent(text)}`
const results = []
const names = []
const plain = (n) => (names.push(n), !/senha|password/i.test(n.names.join(' ').replaceAll('_', ' ')))

async function check(name, text, old) {
  const row = { name }
  results.push(row)
  const s = surface()
  row.app = s.appName ?? s.error
  const where = { pid: s.appPid, startTime: s.startTime, windowId: s.windowId }
  names.length = 0
  const times = []
  let seen = null
  for (let i = 0; i < 12; i++) {
    const t = performance.now()
    seen = await askField(exe, where, plain, signal())
    times.push(Math.round(performance.now() - t))
  }
  row.names = names.at(-1) ?? null
  row.ms = { first: times[0], median: times.toSorted((a, b) => a - b)[6], max: Math.max(...times) }
  row.read = seen?.text === text ? 'same' : (seen?.text?.slice(0, 120) ?? null)
  if (!seen?.text) return console.log(JSON.stringify(row))
  const byPlace = await askField(exe, { ...where, role: seen.role, bounds: seen.bounds }, plain, signal())
  row.byPlace = byPlace?.text === seen.text
  const part = changed(old, seen.text)
  const wrong = await askField(exe, { ...where, part: { at: part.at, length: part.length, whole: textFingerprint('x') } }, plain, signal())
  row.otherText = wrong?.selected ?? null
  const chosen = await askField(exe, { ...where, part: { at: part.at, length: part.length, whole: textFingerprint(seen.text) } }, plain, signal())
  row.selected = chosen?.selected ?? null
  if (!chosen?.selected) return console.log(JSON.stringify(row))
  const job = await prepareNativeExecution(
    exe,
    { ...where, mode: 'act', role: part.old ? 'AXTextField' : 'AXWindow', bounds: s.windowFrame, ...(part.old ? { action: 'paste', text: part.old } : { action: 'live_keys', keys: 'delete' }) },
    performance.now() + 450,
    signal(),
  )
  row.wrote = job ? await job.send() : 'no job'
  job?.discard()
  await sleep(300)
  const now = await askField(exe, where, plain, signal())
  row.back = now?.text === old
  if (!row.back) row.now = now?.text?.slice(0, 160)
  console.log(JSON.stringify(row))
}

for (const app of ['Safari', 'Google Chrome']) {
  if (app !== 'Safari') {
    sh('sudo', ['xattr', '-dr', 'com.apple.quarantine', '/Applications/Google Chrome.app'])
    sh('open', ['-a', app, '--args', '--no-first-run', '--no-default-browser-check', '--force-renderer-accessibility'])
    await sleep(6000)
  }
  for (const kind of ['input', 'textarea', 'rich', 'password', 'shown', 'byId']) {
    sh('open', ['-a', app, at(kind, after)])
    await sleep(kind === 'input' ? 9000 : 4000)
    await check(`${app} ${kind}`, after, before)
  }
  sh('open', ['-a', app, at('input', 'Ana')])
  await sleep(3000)
  await check(`${app} emptied`, 'Ana', '')
  spawnSync('screencapture', ['-x', join(out, `${app}.png`)])
}
writeFileSync(join(out, 'nota.txt'), after)
sh('open', ['-a', 'TextEdit', join(out, 'nota.txt')])
await sleep(5000)
await check('TextEdit', after, before)
spawnSync('screencapture', ['-x', join(out, 'textedit.png')])
writeFileSync(join(out, 'result.json'), JSON.stringify(results, null, 1))
process.exit()
