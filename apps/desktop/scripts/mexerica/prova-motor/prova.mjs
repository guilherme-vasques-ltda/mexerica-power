// Proof, never merged: real Chrome <-> chrome-link <-> a Node server standing for the app.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const at = process.argv.indexOf('--saida')
const out = path.resolve(at > 0 ? process.argv[at + 1] : 'prova-link')
mkdirSync(out, { recursive: true })
const lines = []
const say = (line) => { console.log(line); lines.push(line); writeFileSync(path.join(out, 'proof.log'), lines.join('\n')) }
const check = (name, ok, extra = '') => { say(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra}`); if (!ok) process.exitCode = 1 }
const win = process.platform === 'win32', mac = process.platform === 'darwin'
const src = fileURLToPath(new URL('../../../local-runtime/chrome-link/', import.meta.url))
const HOST = 'app.mexerica.chrome_link_proof', FOLDER = 'Mexerica'

function extension(dir, name, key) {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const der = key ? Buffer.from(key, 'base64') : publicKey.export({ type: 'spki', format: 'der' })
  const id = [...createHash('sha256').update(der).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name, version: '1', key: der.toString('base64'), permissions: ['nativeMessaging'] }))
  writeFileSync(path.join(dir, 'page.html'), '<title>page</title>')
  return { id, dir }
}
const root = mkdtempSync(path.join(os.tmpdir(), 'mxl-'))
const ours = extension(path.join(root, 'ours'), 'Ours', 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsk/qluOAMSVqnon4uYafDwCm0iFDGRnDvpQHULwRpNyB+824qXhyZnvr2rTYOFtEpeuNCFeCYoU1ZmtRZ0xrw1yiiZlYmVZltTTW72sAOjhmen9RjBmqNpzSXRvVV5Y/H9IcD22GUgv8NfXLvGrgqrn/QLNCKRxIwiI/OoclF4ctGrpiUgBAWcipYMme/YH/3TqZ0a/Be5mAELTw9Wz8tzhV6Wv49PXjPzJNsLqx3j4KrFx4xuxiDCa0zyKteg8/0GVYaTaVhhK8DHHrK8hQM/Z5lc9O9YQwn+mAzJ1EH1/g8Qvc2auV7nUyMckCklj4VK0uBEVNfKdUAQwupeG9owIDAQAB'), other = extension(path.join(root, 'other'), 'Other')
const repo = fileURLToPath(new URL('../../../../../', import.meta.url)), desktop = path.join(repo, 'apps/desktop')
const sh = (cmd, cwd = desktop) => { console.log('$ ' + cmd); execFileSync(win ? 'bash' : 'sh', ['-c', cmd], { cwd, stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } }) }
let exe = process.env.LINK_EXE
if (!exe) {
  if (mac) { try { execFileSync('go', ['version']) } catch { sh('brew install go') } }
  sh('git sparse-checkout disable', repo)
  sh('npm install -g pnpm@10 && pnpm install --frozen-lockfile')
  sh(`node local-runtime/prepare.mjs --targets ${process.platform}-${process.arch} --no-openab`)
  sh('pnpm exec vite build')
  sh(win ? 'pnpm exec electron-builder --win nsis:x64 --publish never' : `pnpm exec electron-builder --mac --${process.arch} --dir --publish never -c.mac.identity=- -c.mac.notarize=false`)
  if (win) {
    sh('ls -l release/*.exe')
    execFileSync('powershell', ['-NoProfile', '-Command', "$f = Get-ChildItem release\\*.exe | Select-Object -First 1; $p = Start-Process -FilePath $f.FullName -ArgumentList '/S' -Wait -PassThru; exit $p.ExitCode"], { cwd: desktop, stdio: 'inherit' })
    exe = path.join(process.env.LOCALAPPDATA, 'Programs/Mexerica/resources/local-runtime/chrome-link.exe')
  } else {
    execFileSync('ditto', [path.join(desktop, `release/mac-${process.arch}/Mexerica.app`), '/Applications/Mexerica.app'])
    exe = '/Applications/Mexerica.app/Contents/Resources/local-runtime/chrome-link'
  }
}
check('the installed app carries the program', existsSync(exe), exe)
check('and its licence', existsSync(path.join(path.dirname(exe), 'chrome-link-LICENSE.txt')))
if (mac) {
  say(execFileSync('sh', ['-c', `codesign -dv "${exe}" 2>&1 | grep -iE "flags|identifier"`]).toString().trim())
  execFileSync('codesign', ['--verify', '--strict', exe]); check('its signature verifies', true)
  let whole = 'ok'; try { execFileSync('codesign', ['--verify', '--deep', '--strict', '/Applications/Mexerica.app']) } catch (e) { whole = String(e.stderr) }
  check('the whole app verifies with it inside', whole === 'ok', whole)
}
const profile = path.join(root, 'profile')
const manifest = { name: HOST, description: 'proof', path: exe, type: 'stdio', allowed_origins: [`chrome-extension://${ours.id}/`] }
let manifestFile
if (win) {
  manifestFile = path.join(root, 'host.json')
  execFileSync('reg', ['add', `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST}`, '/ve', '/t', 'REG_SZ', '/d', manifestFile, '/f'])
} else {
  mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true })
  manifestFile = path.join(profile, 'NativeMessagingHosts', `${HOST}.json`)
}
writeFileSync(manifestFile, JSON.stringify(manifest))

const config = win ? process.env.APPDATA : mac ? path.join(os.homedir(), 'Library/Application Support') : (process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'))
const appDir = path.join(config, FOLDER, 'chrome-link')
mkdirSync(appDir, { recursive: true, mode: 0o700 })
const listen = win ? `\\\\.\\pipe\\mexerica-${randomBytes(16).toString('hex')}` : path.join(appDir, 'app.sock')
rmSync(listen, { force: true })
writeFileSync(path.join(appDir, 'endpoint.json'), JSON.stringify({ path: listen }), { mode: 0o600 })
let connections = 0, socket
const frame = (value) => { const body = Buffer.from(JSON.stringify(value)); const head = Buffer.alloc(4); head.writeUInt32LE(body.length); return Buffer.concat([head, body]) }
const app = net.createServer((s) => {
  connections++; socket = s; let held = Buffer.alloc(0)
  s.on('error', () => {})
  s.on('data', (chunk) => {
    held = Buffer.concat([held, chunk])
    while (held.length >= 4 && held.length >= 4 + held.readUInt32LE()) {
      const size = held.readUInt32LE(), message = JSON.parse(held.subarray(4, 4 + size)); held = held.subarray(4 + size)
      s.write(frame({ n: message.n, text: message.text, size: message.fill?.length ?? 0, fill: 'x'.repeat(message.ask ?? 0) }))
    }
  })
})
await new Promise((r) => app.listen(listen, r))
if (!win) chmodSync(listen, 0o600)

const chrome = process.env.CHROME ?? (win ? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync) : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--no-first-run', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
const waiting = new Map(); let nextId = 0, buffer = ''
browser.stdio[4].on('data', (chunk) => { buffer += chunk; const parts = buffer.split('\0'); buffer = parts.pop(); for (const p of parts) { const m = JSON.parse(p); waiting.get(m.id)?.(m) } })
const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
  const id = ++nextId; const timer = setTimeout(() => fail(new Error(`${method} timed out`)), 30_000)
  waiting.set(id, (m) => { clearTimeout(timer); m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result) })
  browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
})
const open = async ({ id, dir }) => {
  const loaded = await send('Extensions.loadUnpacked', { path: dir })
  if (loaded.id !== id) throw new Error(`id ${loaded.id} is not ${id}`)
  const { targetId } = await send('Target.createTarget', { url: `chrome-extension://${id}/page.html` })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  await new Promise((r) => setTimeout(r, 700))
  return async (body) => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true }, sessionId)
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400))
    return r.result.value
  }
}
try {
  say(`Chrome: ${(await send('Browser.getVersion')).product}`)
  const page = await open(ours)
  const t0 = await page(`
    globalThis.got=[]; globalThis.gone=null; globalThis.wake=()=>{};
    globalThis.port=chrome.runtime.connectNative('${HOST}');
    port.onMessage.addListener(m=>{got.push(m);wake()});
    port.onDisconnect.addListener(()=>{gone=chrome.runtime.lastError?.message??'closed';wake()});
    globalThis.next=()=>new Promise((r,f)=>{const t=setTimeout(()=>f(new Error('no answer '+gone)),15000);const look=()=>{if(got.length){clearTimeout(t);r(got.shift())}else if(gone){clearTimeout(t);r({gone})}};wake=look;look()});
    const start=performance.now(); port.postMessage({n:1,text:'olá ção 日本'}); const a=await next();
    return {a,ms:performance.now()-start}`)
  check('a message goes to the app and back', t0.a.n === 1 && t0.a.text === 'olá ção 日本', `first ${Math.round(t0.ms)} ms`)
  const many = await page(`const s=performance.now();for(let i=0;i<50;i++){port.postMessage({n:i});const m=await next();if(m.n!==i)return -1}return (performance.now()-s)/50`)
  check('50 round trips in order', many > 0, `${many.toFixed(2)} ms each`)
  const big = await page(`port.postMessage({n:2,fill:'y'.repeat(500000),ask:900000});const m=await next();return [m.size,m.fill.length]`)
  check('large messages both ways', big[0] === 500000 && big[1] === 900000)
  const pushed = page(`return await next()`)
  await new Promise((r) => setTimeout(r, 1000)); socket.write(frame({ push: 'pause' }))
  check('the app speaks first, while Chrome is silent', (await pushed).push === 'pause')
  check('one connection', connections === 1)
  const stranger = await open(other)
  const refused = await stranger(`return await new Promise(r=>{const p=chrome.runtime.connectNative('${HOST}');p.onDisconnect.addListener(()=>r(chrome.runtime.lastError?.message))})`)
  check('another extension is refused by Chrome', /forbidden/i.test(refused ?? ''), refused)
  // As if someone else's manifest pointed at the program.
  let direct = 0
  try { execFileSync(exe, [`chrome-extension://${other.id}/`], { stdio: 'ignore', timeout: 5000 }) } catch (e) { direct = e.status }
  check('and by the program itself', direct === 1 && connections === 1, `exit ${direct}`)
  const closing = page(`return await next()`); socket.destroy()
  check('the extension learns the app went away', Boolean((await closing).gone))
} catch (error) { check('proof ran', false, String(error)) } finally {
  browser.kill(); app.close()
  if (win) execFileSync('reg', ['delete', `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST}`, '/f'])
  rmSync(appDir, { recursive: true, force: true })
  setTimeout(() => process.exit(), 1500)
}
