// Prova descartável dos documentos do Drive no aplicativo montado: modo Visual, troca de modos e Reunir.
//   node --experimental-strip-types scripts/e2e/documentos.ts <executável> <servidor> <saida>
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { close, openApp, profile, until } from './wikis-app-open.ts'
import type { Open } from './wikis-app-open.ts'
import type { Page } from 'playwright-core'

const [exe, server, out] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const ask = async (a: string) => (await fetch(`${server}/__prova/${a}`)).json() as Promise<any>
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).filter({ visible: true })
const say = (t: string) => console.log(new Date().toISOString().slice(11, 19), t)
let fails = 0
const check = (ok: boolean, t: string) => { say(`${ok ? 'PASSOU' : 'FALHOU'}: ${t}`); if (!ok) fails++ }
let shots = 0
const shot = (p: Page, n: string) => p.screenshot({ path: `${out}/${String(++shots).padStart(2, '0')}-${n}.png` }).catch(() => {})
async function reload(page: Page) {
  await page.evaluate(() => { Object.assign(window, { before: true }); location.reload() })
  await until('reload', () => page.evaluate(() => !('before' in window)))
  await button(page, 'Drive').first().waitFor()
}
async function signIn({ page, email }: Open) {
  await page.locator('input[type=email]').waitFor()
  await page.evaluate(() => { localStorage.setItem('nuphos.locale', 'pt-BR'); Object.assign(window, { before: true }); location.reload() })
  await until('reload', () => page.evaluate(() => !('before' in window)))
  await page.locator('input[type=email]').fill(email)
  await page.keyboard.press('Enter')
  const field = page.locator('input[placeholder="000000"]')
  await field.waitFor()
  await field.fill(await until('code', async () => (await ask(`codigo?email=${encodeURIComponent(email)}`)).code))
  const box = page.getByRole('checkbox').first()
  await box.or(button(page, 'Drive').first()).first().waitFor({ timeout: 90_000 })
  if (await box.isVisible()) {
    for (const d of await page.getByRole('checkbox').all()) await d.check()
    await page.getByRole('button', { name: 'Aceitar e continuar' }).click()
  }
  await button(page, 'Drive').first().waitFor()
}
const drive = (p: Page, team: string, op: object) => p.evaluate(async ([team, op]) => {
  const r = await (window as any).api.mexericaDrive(team, op)
  if (!r.ok) throw new Error(JSON.stringify(r))
  return r.data ?? r.value ?? r
}, [team, op] as const) as Promise<any>
async function openDoc(page: Page, title: string, place: 'Equipe' | 'Pessoal') {
  await button(page, 'Drive').first().click()
  const picker = page.getByRole('combobox').filter({ hasText: /^(Pessoal|Equipe)$/u }).first()
  await picker.waitFor()
  if ((await picker.innerText()) !== place) {
    await picker.click()
    await page.getByRole('option', { name: place, exact: true }).click()
  }
  await page.getByText(title, { exact: true }).filter({ visible: true }).first().click()
  await button(page, 'Markdown').first().waitFor()
}
const mode = async (p: Page, name: 'Markdown' | 'Visual' | 'Pré-visualização') => { await button(p, name).first().click(); await sleep(700) }
const editor = (p: Page) => p.getByRole('textbox', { name: 'Markdown', exact: true }).last()
const text = async (p: Page) => { await mode(p, 'Markdown'); return editor(p).inputValue() }
const away = async (p: Page) => { await button(p, 'Caixa de entrada').first().click(); await sleep(1200) }
const next = (a: Open) => openApp(exe, server, out, { ...a, port: a.port + 1 })

const RICO = [
  '---', 'titulo: Teste', 'etiquetas: [a, b]', '---', '', '# Título  ', '', 'Parágrafo com **negrito**, _itálico_, `código` e [link](https://exemplo.com "dica").', 'Linha com quebra no fim.  ', 'Segunda linha.', '',
  '- item um', '- item dois', '    - recuado com quatro', '\t- recuado com tab', '- [ ] tarefa', '- [x] feita', '', '', '1) primeiro', '2) segundo', '10) décimo', '', '* outro marcador', '+ mais um', '',
  '| Produto | Preço |', '|:--|--:|', '| Café \\| moído | 10 |', '| Chá | `a|b` |', '| curta |', '', 'a | b', '--|--', '1 | 2', '',
  '```js', 'const x = "- não é lista"', '', '| nem | tabela |', '```', '', '~~~', 'til', '~~~', '', '    código recuado', '', '> citação', '> - lista na citação', '', '<div align="center">html</div>', '', 'Nota[^1].', '', '[^1]: texto da nota', '    continua', '', '[ref]: https://exemplo.com', '',
  'Título dois', '===========', '', '***', '', 'Emoji 🍊, árabe مرحبا, espaço no fim   ', '', '', 'Última linha sem quebra',
].join('\n')

await sleep(30_000)
await until('server', async () => (await fetch(`${server}/health/ready`)).ok, 240_000)
const co = await ask('empresa')
const root = profile()
if (process.platform === 'darwin') {
  // A casa descartável não tem chaveiro, e o Mac ficaria esperando alguém responder a um aviso.
  const HOME = join(root, 'home'), file = join(HOME, 'Library/Keychains/prova.keychain-db')
  mkdirSync(join(HOME, 'Library/Keychains'), { recursive: true }); mkdirSync(join(HOME, 'Library/Preferences'), { recursive: true })
  for (const args of [['create-keychain', '-p', 'prova', file], ['list-keychains', '-d', 'user', '-s', file], ['default-keychain', '-d', 'user', '-s', file], ['unlock-keychain', '-p', 'prova', file], ['set-keychain-settings', file]])
    execFileSync('security', args, { env: { ...process.env, HOME }, stdio: 'inherit' })
}
let a = await openApp(exe, server, out, { name: 'a', email: co.a, root, port: 9611 })
await signIn(a)
const T = co.teamId
const make = async (scope: 'team' | 'personal', title: string, content: string) =>
  (await drive(a.page, T, { kind: 'create', input: { scope, folder: '', template: false, title, content } })).id as string
const read = (id: string) => drive(a.page, T, { kind: 'read', id })
const BASE = 'Abertura do texto.\n\n- maçã\n- pera\n\n| Fruta | Preço |\n| --- | --- |\n| Uva | 5 |\n\nFecho do texto.\n'
const visual = await make('team', 'Prova visual', BASE)
const ricos: [string, string, string][] = []
for (const [scope, place] of [['team', 'Equipe'], ['personal', 'Pessoal']] as const)
  for (const [n, t] of [['LF', RICO], ['CRLF', RICO.replaceAll('\n', '\r\n')], ['final', RICO + '\n\n\n']] as const)
    ricos.push([await make(scope, `Rico ${n}`, t), `Rico ${n}`, place])
const guardado = new Map<string, any>()
for (const [id] of ricos) guardado.set(id, await read(id))
await reload(a.page)
const step = async (name: string, run: () => Promise<void>) => {
  try { await run() } catch (e) { fails++; say(`FALHOU: ${name}: ${String(e).split('\n').slice(0, 5).join(' | ')}`); await shot(a.page, `erro-${name}`) }
}

// 1. Visual, sem salvar.
await step('visual-fechar', async () => {
  await openDoc(a.page, 'Prova visual', 'Equipe'); await mode(a.page, 'Visual')
  await a.page.getByRole('textbox', { name: 'Item 1', exact: true }).fill('maçã verde')
  await a.page.getByRole('textbox', { name: 'Preço, linha 1' }).fill('7').catch(async () => { await a.page.locator('table input').last().fill('7') })
  await shot(a.page, 'visual-editado')
  const quero = BASE.replace('- maçã', '- maçã verde').replace('| 5 |', '| 7 |')
  const antes = await text(a.page); await mode(a.page, 'Visual')
  check(antes === quero, `editar no Visual muda só o que foi mexido ${antes === quero ? '' : JSON.stringify(antes)}`)
  await away(a.page)
  check(await close(a), 'Visual: fechou fora do documento'); a = await next(a); await button(a.page, 'Drive').first().waitFor()
  await openDoc(a.page, 'Prova visual', 'Equipe')
  const voltou = await text(a.page); await shot(a.page, 'visual-voltou')
  check(voltou === quero, `Visual, sair e fechar: o texto voltou ${voltou === quero ? '' : JSON.stringify(voltou)}`)
  await mode(a.page, 'Visual'); await a.page.getByRole('textbox', { name: 'Item 2', exact: true }).fill('pera madura')
  await button(a.page, 'Editar texto').first().click(); await a.page.getByRole('textbox', { name: 'Texto do bloco 1', exact: true }).fill('Abertura nova.')
  await sleep(12_000); a.child.kill('SIGKILL'); await sleep(4000); await a.browser.close().catch(() => {})
  a = await next(a); await button(a.page, 'Drive').first().waitFor(); await openDoc(a.page, 'Prova visual', 'Equipe')
  const q2 = quero.replace('- pera', '- pera madura').replace('Abertura do texto.', 'Abertura nova.'), v2 = await text(a.page)
  await shot(a.page, 'visual-forca')
  check(v2 === q2, `Visual, com um bloco aberto e encerrado à força: o texto voltou ${v2 === q2 ? '' : JSON.stringify(v2)}`)
  check((await read(visual)).content === BASE, 'Visual: o que estava salvo não mudou')
  await button(a.page, 'Salvar').first().click(); await sleep(2500)
  check((await read(visual)).content === q2, 'Visual: salvar grava exatamente o que estava na tela')
})

// 2. Trocar de modo sem mexer.
for (const [id, title, place] of ricos) await step(`trocar-${title}-${place}`, async () => {
  const p = a.page, antes = guardado.get(id)
  await openDoc(p, title, place); const m0 = await text(p)
  for (let i = 0; i < 3; i++) { await mode(p, 'Visual'); if (!i) await shot(p, `rico-${title}-${place}`); await mode(p, i % 2 ? 'Pré-visualização' : 'Markdown') }
  await mode(p, 'Visual')
  const fields = p.locator('[data-block] textarea, [data-block] input')
  const n = await fields.count()
  for (let i = 0; i < n; i++) await fields.nth(i).focus()
  const aviso = () => p.getByRole('button', { name: /^(Fechar|Dispensar|Fechar aviso|Close)/u }).filter({ visible: true })
  for (const b of await aviso().all()) await b.click({ timeout: 2000 }).catch(() => {})
  const edits = button(p, 'Editar texto'), m = await edits.count()
  for (let i = 0; i < m; i++) { await button(p, 'Editar texto').nth(i).focus(); await p.keyboard.press('Enter'); await sleep(60); await p.keyboard.press('Escape'); await sleep(60) }
  await sleep(1500)
  const m1 = await text(p)
  check(m1 === m0, `${title} (${place}): trocar de modo e passar por ${n} campos e ${m} blocos não muda o texto na tela`)
  check((await p.getByText('Alterações não salvas').filter({ visible: true }).count()) === 0, `${title} (${place}): não aparece como alterado`)
  await away(p)
  const depois = await read(id)
  check(depois.content === antes.content && depois.version === antes.version, `${title} (${place}): o arquivo guardado é idêntico, versão ${antes.version} e ${depois.version}`)
})

// 3. Duas edições e Reunir.
const outro = async (id: string, from: string, to: string) => {
  const d = await read(id)
  await drive(a.page, T, { kind: 'change', id, version: d.version, change: { action: 'edit', title: d.title, folder: d.folder, template: d.template, content: d.content.replace(from, to) } })
}
const JOIN = 'Primeira parte.\n\n- um\n- dois\n\nSegunda parte.\n\nTerceira parte.\n'
for (const jeito of ['Markdown', 'Visual'] as const) await step(`reunir-${jeito}`, async () => {
  const title = `Reunir ${jeito}`, id = await make('personal', title, JOIN); await reload(a.page); const p = a.page
  await openDoc(p, title, 'Pessoal'); await mode(p, jeito)
  await outro(id, 'Terceira parte.', 'Terceira parte, do outro computador.')
  if (jeito === 'Markdown') await editor(p).fill(JOIN.replace('Primeira parte.', 'Primeira parte, daqui.'))
  else await p.getByRole('textbox', { name: 'Item 1', exact: true }).fill('um, daqui')
  await button(p, 'Ver versão mais recente').first().waitFor()
  await button(p, 'Ver versão mais recente').first().click(); await button(p, 'Reunir as duas edições').first().waitFor(); await shot(p, `reunir-${jeito}`)
  await button(p, 'Reunir as duas edições').first().click(); await sleep(3000)
  const quero = JOIN.replace('Terceira parte.', 'Terceira parte, do outro computador.').replace(jeito === 'Markdown' ? 'Primeira parte.' : '- um', jeito === 'Markdown' ? 'Primeira parte, daqui.' : '- um, daqui')
  const salvo = (await read(id)).content, tela = await text(p)
  check(salvo === quero && tela === quero, `Reunir no ${jeito}: as duas edições ficaram, no arquivo e na tela ${salvo === quero ? '' : JSON.stringify(salvo)}`)
})
await step('reunir-depois-de-fechar', async () => {
  const id = await make('personal', 'Reunir depois', JOIN); await reload(a.page); let p = a.page
  await openDoc(p, 'Reunir depois', 'Pessoal')
  await outro(id, 'Terceira parte.', 'Terceira parte, do outro computador.')
  await editor(p).fill(JOIN.replace('Primeira parte.', 'Primeira parte, daqui.'))
  await button(p, 'Ver versão mais recente').first().waitFor(); await away(p)
  await close(a); a.child.kill('SIGKILL'); await sleep(2000); a = await next(a); p = a.page; await button(p, 'Drive').first().waitFor()
  await openDoc(p, 'Reunir depois', 'Pessoal')
  check((await text(p)).includes('Primeira parte, daqui.'), 'conflito, fechar e reabrir: a edição daqui voltou')
  await button(p, 'Ver versão mais recente').first().click(); await button(p, 'Reunir as duas edições').first().waitFor()
  await button(p, 'Reunir as duas edições').first().click(); await sleep(3000)
  const salvo = (await read(id)).content
  check(salvo.includes('Primeira parte, daqui.') && salvo.includes('do outro computador.'), 'conflito, fechar, reabrir e Reunir: as duas edições ficaram')
})
await step('mesmo-trecho', async () => {
  const id = await make('personal', 'Mesmo trecho', JOIN); await reload(a.page); const p = a.page
  await openDoc(p, 'Mesmo trecho', 'Pessoal')
  await outro(id, 'Segunda parte.', 'Segunda parte, de lá.')
  await editor(p).fill(JOIN.replace('Segunda parte.', 'Segunda parte, daqui.'))
  await button(p, 'Ver versão mais recente').first().click(); await button(p, 'Descartar rascunho').first().waitFor(); await sleep(800); await shot(p, 'mesmo-trecho')
  check((await button(p, 'Reunir as duas edições').count()) === 0, 'mesmo trecho: não oferece Reunir')
  const tela = await p.getByRole('dialog').last().innerText()
  check(tela.includes('de lá') && tela.includes('daqui'), 'mesmo trecho: mostra os dois textos')
  check((await read(id)).content.includes('de lá'), 'mesmo trecho: nada foi gravado por cima')
  await p.keyboard.press('Escape'); await sleep(500)
  check((await text(p)).includes('Segunda parte, daqui.'), 'mesmo trecho: a edição daqui continua na tela')
})
writeFileSync(`${out}/rico.md`, RICO)
say(`FIM falhas=${fails}`)
await close(a); a.child.kill('SIGKILL'); process.exit(fails ? 1 : 0)
