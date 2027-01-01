// Disposable proof, never merged: the Vault page of a project on the app assembled on this machine,
// with the real Claude Code and a simulated AI. The steps are the ones that run on Linux.
import { randomUUID } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

import { bench, desktop, reporter, root, until, wait } from './bancada.mjs'
import { log, model } from './modelo.mjs'

const { values } = parseArgs({ options: { saida: { type: 'string' }, rodadas: { type: 'string' } } })
const out = resolve(values.saida)
const say = reporter(out)
const results = []
let page, stop = () => {}
const g = { wait, note: say }
g.shot = (n) => page.screenshot({ path: join(out, n + '.png'), animations: 'disabled' }).catch((e) => say('sem imagem', n, String(e).slice(0, 100)))
g.certo = (name, ok, seen) => {
  results.push({ name, ok, seen })
  say(ok ? 'PASSOU' : 'FALHOU', name, ok ? '' : JSON.stringify(seen ?? null).slice(0, 1500))
  writeFileSync(join(out, 'resultado.json'), JSON.stringify(results, null, 1))
}
try {
  g.solta = join(out, 'release')
  const ai = await model({ free: g.solta, record: join(out, 'pedidos.jsonl') })
  const b = await bench(out, say)
  ;({ page, stop } = b)
  const { api, stack } = b
  const teamId = stack.teamId
  Object.assign(g, { page, stack, artifacts: out })
  page.setDefaultTimeout(40_000)
  for (const name of ['Explorar sem conectar IA', 'Não usar', 'Agora não', 'Dispensar']) {
    const x = page.getByRole('button', { name, exact: true }).first()
    if (await x.isVisible().catch(() => false)) { await x.click(); await wait(2000) }
  }
  await g.shot('00-entrou')
  const call = (f, ...args) => page.evaluate(([f, args]) => window.api[f](...args).then(() => 'ok').catch((e) => 'E ' + e.message), [f, args])
  await call('localRuntimeAdopt', 'claude-code')
  say('modelo:', await call('localRuntimeSetCustomProvider', 'claude-code', { baseUrl: ai, models: ['modelo-de-teste'], apiKey: 'chave-falsa-123456' }))
  for (let i = 0; i < 8 && (await call('localRuntimeAdopt', 'claude-code')) !== 'ok'; i++) await wait(4000)
  const engine = await until('claude ligado', async () => (await api('GET', `/teams/${teamId}/agent-runtimes`)).runtimes.find((r) => r.provider === 'claude-code' && r.local?.online), 180_000)
  say('motor ligado')

  g.traz = (f) => import(pathToFileURL(join(root, 'scripts/e2e', f)).href)
  g.palavra = (l, k) => JSON.parse(readFileSync(join(desktop, `src/i18n/locales/${l}.json`), 'utf8'))[k] ?? k
  const { joinTeam } = await g.traz('dashboard-scenarios.ts')
  const { rest } = await g.traz('leave-helpers.ts')
  g.valor = 'ficticio-' + randomUUID()
  const enrolled = await page.evaluate(() => window.api.vaultEnroll())
  await page.evaluate(([v, d]) => window.api.vaultSet('LOJA_API_KEY', v, [d], null), [g.valor, enrolled.thisDeviceId])
  say('chave no Cofre')
  g.bruno = await joinTeam(stack, 'bruno')
  g.ana = rest(stack, stack.token)
  g.dele = rest(stack, g.bruno.token)
  g.device = await until('o computador', () => /"agent\.local_runtime\.tunnel_opened".*"device_id":"([^"]+)"/.exec(readFileSync(join(out, 'servidor.log'), 'utf8'))?.[1])
  const { MongoClient } = createRequire(join(root, 'apps/backend/package.json'))('mongodb')
  const client = await MongoClient.connect(b.uri)
  const name = (await client.db().admin().listDatabases()).databases.map((d) => d.name).find((x) => !['admin', 'local', 'config'].includes(x))
  g.db = client.db(name)
  g.linhas = () => g.db.collection('mexerica_vault_openings').find().toArray()
  g.eu = (await g.db.collection('vault_items').findOne({ name: 'LOJA_API_KEY' })).userId
  g.log = () => log
  g.diz = (who, chat, text) => who('POST', `/agent/conversations/${chat}/channel-messages?teamId=${teamId}`, { teamId, text })
  g.ate = async (o, f, s = 60) => { for (const end = Date.now() + s * 1000; Date.now() < end; await wait(50)) { const r = await f(); if (r) return r } throw new Error('não veio: ' + o) }
  g.chama = (tool, args) => `E2E_CALL ${tool} ${JSON.stringify({ label: 'x', device: g.device, ...args })}`
  g.resposta = async (from, tool) => { const e = await g.ate('chamada de ' + tool, () => g.log().slice(from).find((e) => e.event === 'called' && e.name === tool), 90); const t = e.result.content?.[0]?.text ?? ''; try { return JSON.parse(t) } catch { return { texto: t, error: /error/i.test(t) ? t : undefined } } }
  g.fim = (m, s) => g.ate('fim de ' + m, () => g.log().some((e) => e.marker === 'E2E_DELIVERY:' + m), s)
  g.m = () => 'v' + randomUUID().slice(0, 8)
  g.marcaErro = 'E2E_ERRO'
  g.erra = async () => { writeFileSync(g.solta, ''); await wait(1500); rmSync(g.solta, { force: true }) }
  const bot = (await g.ana('POST', '/agent/bots', { teamId, title: 'Loja', avatar: '07-ada', agentRuntime: 'claude-code', runtimeId: engine.id })).sessionId
  await g.ana('PUT', '/agent/auto-mode/bypass', { sessionId: bot, bypass: true })
  const chat = (await g.ana('POST', '/agent/channels', { teamId, title: 'Loja sala', group: true })).sessionId
  await g.ana('POST', `/agent/conversations/${chat}/participants?teamId=${teamId}`, { teamId, userIds: [g.bruno.id] })
  await g.ana('POST', `/agent/conversations/${chat}/agents?teamId=${teamId}`, { teamId, sessionId: bot })
  g.a = { bot, chat }

  for (const step of ['pagina', 'uso', 'proprias', 'morte', 'telas']) {
    say('passo', step)
    try { await (await import(`./${step}.mjs`)).default(g) } catch (e) { g.certo('passo ' + step, false, String(e?.stack ?? e)); await g.shot('erro-' + step) }
  }
} catch (e) {
  g.certo('roteiro até o fim', false, String(e?.stack ?? e))
  if (page) await g.shot('falha')
}
say(`${results.filter((r) => r.ok).length} de ${results.length}`)
stop()
await wait(1500)
process.exit(results.length >= 6 && results.every((r) => r.ok) ? 0 : 1)
