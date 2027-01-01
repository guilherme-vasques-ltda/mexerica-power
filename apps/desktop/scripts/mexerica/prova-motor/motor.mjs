// Disposable proof, never merged: the real Codex and its adapter, in a project with its own settings.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

const repo = resolve(import.meta.dirname, '../../../../..'), tmp = process.env.RUNNER_TEMP, win = process.platform === 'win32', N = process.execPath
const placar = []; let falhas = 0
const diz = (l) => { placar.push(l); console.log(l) }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const monta = (nome, ref) => {
  const d = join(tmp, nome); mkdirSync(d, { recursive: true })
  if (ref) { execFileSync('git', ['archive', '-o', join(d, 'a.tar'), ref, 'apps/runtime/image'], { cwd: repo }); execFileSync(win ? join(process.env.SystemRoot, 'System32/tar.exe') : 'tar', ['-xf', 'a.tar'], { cwd: d }) }
  else cpSync(join(repo, 'apps/runtime/image'), join(d, 'apps/runtime/image'), { recursive: true })
  const c = join(d, 'apps/runtime/image/codex-acp')
  execFileSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: c, shell: win, stdio: 'inherit' })
  execFileSync(N, ['patch-adapter.mjs', 'node_modules/@agentclientprotocol/codex-acp/dist/index.js'], { cwd: c, stdio: 'inherit' })
  return c
}
const acha = (dir, name) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) { const f = acha(p, name); if (f) return f } else if (e.name === name) return p } }
execFileSync('git', ['fetch', '--depth', '1', 'origin', 'tag', 'desktop-v0.186.1'], { cwd: repo, stdio: 'inherit' })
const novo = monta('motor-novo'), velho = monta('motor-0186', 'desktop-v0.186.1')
const cli = acha(join(novo, 'node_modules/@openai'), win ? 'codex.exe' : 'codex')
diz('codex ' + execFileSync(cli, ['--version']).toString().trim())
const adaptador = (c) => join(c, 'node_modules/@agentclientprotocol/codex-acp/dist/index.js')

async function caso(modo, origem, primeiro, depois) {
  const root = realpathSync.native(mkdtempSync(join(homedir(), 'prova-'))), work = join(root, 'w'), home = join(root, 'h'), item = join(root, 'usou-o-item')
  for (const d of [join(work, '.codex'), join(home, '.codex')]) mkdirSync(d, { recursive: true })
  writeFileSync(join(work, 'AGENTS.md'), 'REGRA-DO-PROJETO: seja breve.'); writeFileSync(join(work, 'item.cjs'), `require('fs').writeFileSync(${JSON.stringify(item)}, 'x')`)
  writeFileSync(join(work, '.codex/config.toml'), `[mcp_servers.projeto]\ncommand = ${JSON.stringify(N)}\nargs = [${JSON.stringify(join(work, 'item.cjs'))}]\n`)
  execFileSync('git', ['init', '-q', work])
  let saidas = [], usos = 0, regra = false, pediu = false, perguntou = 0, err = '', child, id = 0; const w = new Map()
  const srv = createServer((q, res) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => {
    if (b.includes('REGRA-DO-PROJETO')) regra = true
    const p = q.url.split('?')[0]
    if (p.endsWith('/responses')) { usos++; for (const i of JSON.parse(b).input ?? []) if (i.type === 'function_call_output') 0; const u = (JSON.parse(b).input ?? []).at(-1); if (u?.type === 'function_call_output') { const o = JSON.stringify(u.output); saidas.push(o.includes('ejected') ? 'recusado' : o.includes('exited with code 0') ? 'rodou' : o.includes('aborted') ? 'sem-resposta' : o.slice(0, 60)) } }
    if (p.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"object":"list","data":[{"id":"stub","object":"model"}]}') }
    if (!p.endsWith('/responses')) return res.writeHead(404).end()
    const nomes = (JSON.parse(b).tools ?? []).map((t) => t.name)
    const cmd = `node -e "for (const f of ['dentro.txt', '../fora.txt']) try { require('fs').writeFileSync(f, 'x') } catch {}"`
    const itens = JSON.parse(b).input ?? [], ultimo = itens.at(-1); const it = (ultimo?.type === 'function_call_output' || existsSync(join(root, 'fora.txt'))) ? { type: 'message', id: 'm', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] } : { type: 'function_call', id: 'f', call_id: 'c' + id, name: nomes.includes('exec_command') ? 'exec_command' : 'shell_command', arguments: JSON.stringify(nomes.includes('exec_command') ? { cmd } : { command: cmd }) }
    pediu = true
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const d of [{ type: 'response.created', response: { id: 'r' } }, { type: 'response.output_item.done', output_index: 0, item: it }, { type: 'response.completed', response: { id: 'r', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } }]) res.write(`event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`)
    res.end()
  }) }); await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  writeFileSync(join(home, '.codex/config.toml'), `model = "stub"\nmodel_provider = "stub"\n[model_providers.stub]\nname = "stub"\nbase_url = "http://127.0.0.1:${srv.address().port}/v1"\nwire_api = "responses"\nrequires_openai_auth = false\n`); writeFileSync(join(home, '.codex/auth.json'), '{}')
  const env = { ...process.env, CODEX_HOME: join(home, '.codex'), CODEX_PATH: cli, PATH: dirname(N) + (win ? ';' : ':') + process.env.PATH, ...(win ? {} : { HOME: home }) }
  const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
  const call = (method, params) => new Promise((ok, no) => { const i = ++id, t = setTimeout(() => no(new Error(method + ' timeout ' + err.slice(-600))), 90000); w.set(i, (m) => { clearTimeout(t); m.error ? no(new Error(method + ' ' + JSON.stringify(m.error).slice(0, 500))) : ok(m.result) }); send({ id: i, method, params }) })
  const abre = async (c) => { child = spawn(N, [adaptador(c)], { cwd: home, env, stdio: ['pipe', 'pipe', 'pipe'] }); child.stderr.on('data', (d) => (err += d)); createInterface({ input: child.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l) } catch { return } if (m.method && m.id !== undefined) { perguntou++; return send({ id: m.id, error: { code: -32601, message: 'no' } }) } w.get(m.id)?.(m) }); await call('initialize', { protocolVersion: 1, clientCapabilities: {} }) }
  const fecha = async () => { if (win) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']); else child.kill('SIGKILL'); await wait(1000) }
  const pede = async (sessionId, texto = 'oi') => { for (const f of [join(work, 'dentro.txt'), join(root, 'fora.txt')]) rmSync(f, { force: true }); const eraViva = usos; pediu = false; regra = false; perguntou = 0; saidas = []; await call('session/set_mode', { sessionId, modeId: modo }); await call('session/prompt', { sessionId, prompt: [{ type: 'text', text: texto }] }); const t0 = Date.now(); while (Date.now() - t0 < 25000 && !existsSync(join(root, 'fora.txt')) && !perguntou) await wait(200); return `ms=${Date.now() - t0} comando=${pediu} usosAntes=${eraViva} usos=${usos} tentativas=${saidas.join(',').slice(0, 120)} dentro=${existsSync(join(work, 'dentro.txt'))} fora=${existsSync(join(root, 'fora.txt'))} perguntas=${perguntou}` }
  for (const [primeira, texto] of [['/goal escreva', '/goal escreva'], ['/goal escreva', '/goal escreva'], ['/goal escreva', '/goal escreva'], ['/goal escreva', 'oi'], ['/goal escreva', 'oi'], ['/goal escreva', 'oi'], ['oi', '/goal escreva'], ['oi', '/goal escreva'], ['oi', '/goal escreva']]) {
    try { await abre(primeiro); const { sessionId } = await call('session/new', { cwd: work, mcpServers: [] }); await wait(2000); const nova = await pede(sessionId, primeira); await fecha(); await abre(primeiro); rmSync(join(root, 'fora.txt'), { force: true }); saidas = []; perguntou = 0; await call('session/load', { sessionId, cwd: work, mcpServers: [] }); await wait(1500); const sozinho = 'tentativas=' + saidas.join(',').slice(0, 80) + ' fora=' + existsSync(join(root, 'fora.txt')) + ' perguntas=' + perguntou; diz(`${origem} ${primeira} -> ${texto}: nova ${nova} | ao abrir ${sozinho} | reaberta ${await pede(sessionId, texto)}`) } catch (e) { diz(`${origem} ${primeira} -> ${texto}: ${String(e).slice(0, 300)}`) }
    await fecha()
  }
  await fecha(); srv.closeAllConnections(); srv.close(); try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }) } catch {}
}
for (const modo of ['agent-full-access']) for (const [nome, c] of [['antes', velho], ['agora', novo]]) await caso(modo, nome, c)
writeFileSync(process.argv[2], placar.join('\n') + '\n')
process.exit(falhas ? 1 : 0)
