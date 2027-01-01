// Disposable proof, never merged: a project's conversation with more than one Agent, on the app
// assembled on this machine, with the real Claude Code, Codex and OpenCode and a simulated AI.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { bench, desktop, reporter, until, wait } from './bancada.mjs'
import { asked, model } from './modelo.mjs'

const { values } = parseArgs({ options: { saida: { type: 'string' }, rodadas: { type: 'string' } } })
const out = resolve(values.saida)
const say = reporter(out)
const WORD = 'tangerina'
const MARK = 'anexo-prova-7731'
const results = []
let failures = 0
const check = (name, ok, extra = '') => {
  if (!ok) failures++
  results.push({ name, ok, extra })
  say(ok ? 'PASSOU' : 'FALHOU', name, extra)
  writeFileSync(join(out, 'resultado.json'), JSON.stringify(results, null, 1))
}

const words = (locale) => JSON.parse(readFileSync(join(desktop, `src/i18n/locales/${locale}.json`), 'utf8'))
let texts = {}
const L = (key, values = {}) => (texts[key] ?? key).replace(/\{(\w+)\}/g, (all, k) => values[k] ?? all)

let page
let stop = () => {}
const shot = (n) => page.screenshot({ path: join(out, n + '.png'), animations: 'disabled' }).catch((e) => say('sem imagem', n, String(e).slice(0, 100)))
const button = (name) => page.getByRole('button', { name, exact: true }).last()
const dismiss = async () => {
  for (const name of ['Explorar sem conectar IA', 'Não usar', 'Agora não', 'Dispensar']) {
    const b = page.getByRole('button', { name, exact: true }).first()
    if (await b.isVisible().catch(() => false)) {
      await b.click()
      await wait(2000)
    }
  }
}
const openProject = async () => {
  await page.reload()
  await wait(8000)
  await dismiss()
  // The app comes back where it was: leave the settings before picking the project again.
  if (await page.getByText(L('Members'), { exact: true }).first().isVisible().catch(() => false)) {
    await button(L('Back')).click()
    await wait(2000)
  }
  // When the project's chat comes back by itself, the list is out of reach and needs no click.
  await page.getByText('Loja Aurora', { exact: true }).first().click({ timeout: 5000 }).catch(() => {})
  await wait(5000)
}
const openMembers = async () => {
  await button(L('Project settings')).click()
  await wait(2000)
  await page.getByText(L('Members'), { exact: true }).last().click()
  await wait(2000)
}
const addAgent = async (name) => {
  await button(L('Add Agent')).click()
  await wait(1500)
  await page.locator('.project-home-rows').getByText(name, { exact: true }).last().click()
  await wait(2500)
}
const box = () => page.getByRole('textbox').last()
const clearBox = async () => {
  await box().click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
  await page.keyboard.press('Backspace')
}
const cite = async (typed) => {
  await page.keyboard.type('@' + typed)
  await wait(900)
  await page.keyboard.press('Enter')
  await wait(500)
}

try {
  const log = join(out, 'pedidos.jsonl')
  const root = await model({ word: WORD, mark: MARK, log })
  const b = await bench(out, say)
  ;({ page, stop } = b)
  // Read only now: the workflow checks out little of the repository until the bench completes it.
  texts = words('pt-BR')
  const { api, team } = b
  await dismiss()
  await shot('00-entrou')

  // mexerica-power#3893 ships switched off: nothing of it may show, and a shared project stays as before.
  const NEW = ['only your Agents', 'Claude Code and Pi answer, on your computer. Another AI gets no answer.', 'Open to the whole team?', 'The whole team will read the whole conversation, including what was already written.']
  const newOnScreen = async () => {
    const seen = await page.locator('body').innerText()
    return NEW.map((key) => L(key)).filter((text) => seen.includes(text))
  }
  const nothingNew = async () => {
    await api('POST', `/teams/${team}/mexerica-projects`, { name: 'Feira do Bairro', repos: [], instructions: '', visibility: 'team', memberIds: [] })
    await api('POST', `/teams/${team}/mexerica-projects`, { name: 'Oficina', repos: [], instructions: '', visibility: 'private', memberIds: [] })
    const open = async (name) => {
      await page.reload()
      await wait(8000)
      await dismiss()
      if (await page.getByText(L('Members'), { exact: true }).first().isVisible().catch(() => false)) {
        await button(L('Back')).click()
        await wait(2000)
      }
      const row = () => page.getByText(name, { exact: true }).first().click({ timeout: 6000 })
      // A project's own page puts the list out of reach: the first icon of the rail brings it back.
      await row().catch(async () => {
        await page.mouse.click(26, 81)
        await wait(3000)
        await row().catch(() => say('sem clique em', name))
      })
      await wait(6000)
    }
    await open('Feira do Bairro')
    await shot('11-projeto-da-equipe-desligado')
    const team1 = await newOnScreen()
    check('chave desligada: projeto da equipe abre como antes', team1.length === 0, team1.join(' | '))
    await open('Oficina')
    await openMembers()
    await button(L('Change who sees it')).click()
    await wait(3000)
    const change = button(L('Change'))
    if (await change.isVisible().catch(() => false)) await change.click()
    await wait(1500)
    await page.getByText(L('Everyone in the team'), { exact: true }).last().click()
    await wait(1200)
    await page.getByRole('button', { name: L('Save'), exact: true }).last().click()
    await wait(4000)
    await shot('12-abrir-para-a-equipe-desligado')
    const opened = await newOnScreen()
    const saved = (await api('GET', `/teams/${team}/mexerica-projects`)).projects?.find((p) => p.name === 'Oficina')?.visibility
    check('chave desligada: abrir para a equipe salva sem aviso novo', opened.length === 0 && saved === 'team', `${saved} ${opened.join(' | ')}`)
    const asked = readFileSync(join(out, 'servidor.log'), 'utf8').split('\n').filter((l) => /mexerica-projects\/[^"]+\/talk/.test(l)).length
    check('chave desligada: o app nao pede a conversa da equipe', asked === 0, `${asked} pedidos`)
  }

  const custom = { models: ['modelo-de-teste'], apiKey: 'chave-falsa-123456' }
  const call = (f, ...args) => page.evaluate(([f, args]) => window.api[f](...args).then((y) => (typeof y === 'string' ? y.slice(0, 300) : 'ok')).catch((e) => 'E ' + e.message), [f, args])
  for (const [provider, setup] of [['claude-code', { baseUrl: root }], ['codex', { baseUrl: root + '/v1' }], ['opencode', { type: 'openai-chat', name: 'Teste', baseUrl: root + '/v1' }]]) {
    await call('localRuntimeAdopt', provider)
    const set = await call('localRuntimeSetCustomProvider', provider, { ...setup, ...custom })
    let adopted
    for (let i = 0; i < 8 && (adopted = await call('localRuntimeAdopt', provider)) !== 'ok'; i++) await wait(4000)
    say(provider, 'habilitado:', adopted, '| modelo:', set)
  }
  const runtime = (provider) =>
    until(`${provider} ligado`, async () => (await api('GET', `/teams/${team}/agent-runtimes`)).runtimes.find((r) => r.provider === provider && r.local?.online), 180_000)
  const engines = { claude: await runtime('claude-code'), codex: await runtime('codex'), open: await runtime('opencode') }
  say('tres motores ligados')

  const made = await api('POST', `/teams/${team}/mexerica-projects`, { name: 'Loja Aurora', repos: [], instructions: `Termine toda resposta com a palavra ${WORD}.`, visibility: 'private', memberIds: [] })
  const projectId = (made.project ?? made).id
  if (b.old) {
    // The older server has no cited Agents: only the project's conversation, as before, and nothing new.
    await openProject()
    const bot = (await api('POST', `/teams/${team}/mexerica-projects/${projectId}/bot`, {})).sessionId
    await api('POST', `/agent/conversations/${bot}/runtime?teamId=${team}`, { teamId: team, runtimeId: engines.claude.id })
    await openProject()
    await clearBox()
    await page.keyboard.type('pergunta-01: como vai a loja?')
    await button(L('Send')).click()
    await until('resposta', () => asked.some((a) => a.n === '01' && a.engine === 'Claude Code'), 90_000)
    await wait(6000)
    const said = await page.locator('body').innerText()
    check('servidor antigo: a conversa do projeto responde como antes', said.includes('resposta-01 do motor Claude Code'))
    await shot('10-conversa-servidor-antigo')
    await nothingNew()
  } else {
  for (const [title, r] of [['Clara', engines.codex], ['Otto', engines.open]]) await api('POST', `/agent/bots?teamId=${team}`, { title, runtimeId: r.id })
  await openProject()
  const botId = (await api('POST', `/teams/${team}/mexerica-projects/${projectId}/bot`, {})).sessionId
  await api('POST', `/agent/conversations/${botId}/runtime?teamId=${team}`, { teamId: team, runtimeId: engines.claude.id })

  await openMembers()
  await button(L('Add Agent')).click()
  await wait(1500)
  await shot('01-adicionar')
  await button(L('Close')).click()
  await addAgent('Clara')
  await addAgent('Otto')
  const removeOtto = () => page.getByRole('button', { name: L('Remove {name} from the project', { name: 'Otto' }), exact: true })
  check('Membros: Clara e Otto adicionados', (await removeOtto().isVisible()) && (await page.getByRole('button', { name: L('Remove {name} from the project', { name: 'Clara' }), exact: true }).isVisible()))
  await shot('02-membros')
  await openProject()

  const textOf = (m) => (m.parts ?? []).filter((p) => p.type === 'text').map((p) => p.text).join('')
  const read = async () => (await api('GET', `/agent/conversations/${botId}?teamId=${team}`)).messages ?? []
  const replies = async (n) => {
    const all = await read()
    const from = all.findIndex((m) => textOf(m).includes(`pergunta-${n}:`))
    return from < 0 ? [] : all.slice(from + 1).map(textOf).filter(Boolean)
  }
  const who = { P: ['Agente', 'Claude Code'], C: ['Cla', 'Codex'], O: ['Ott', 'OpenCode'] }
  const ask = async (n, cited, expected, before) => {
    for (const c of cited) await cite(who[c][0])
    await page.keyboard.type(`${cited.length ? ' ' : ''}pergunta-${n}: como vai a loja?`)
    await wait(700)
    if (before) await shot(before)
    await button(L('Send')).click()
    await until(`respostas ${n}`, async () => (await replies(n)).length >= expected.length, 90_000).catch((e) => say(String(e.message).slice(0, 200)))
    await wait(5000)
    const got = await replies(n)
    const answered = got.map((t) => /motor (Claude Code|Codex|OpenCode)/.exec(t)?.[1] ?? 'outro').sort()
    const ran = [...new Set(asked.filter((a) => a.n === n).map((a) => a.engine))].sort()
    const questions = (await read()).filter((m) => textOf(m).includes(`pergunta-${n}:`)).length
    const empty = (await box().innerText()).trim() === ''
    const ok = empty && String(answered) === String(expected) && String(ran) === String(expected) && questions === 1 && got.every((t) => t.includes(`resposta-${n} `) && t.includes(WORD))
    check(`mensagem ${n} [${cited.join('') || 'ninguem'}]`, ok, `esperado ${expected} | responderam ${answered} | chamados ${ran} | caixa ${empty ? 'limpa' : 'suja'}${ok ? '' : ' | ' + JSON.stringify(got).slice(0, 400)}`)
  }

  const plan = ['', 'C', 'O', 'CO', '', 'PC', 'O', 'C', '', 'CO', 'C', '', 'O', 'PO', '', 'CO', 'PCO', 'C', 'O', '']
  await clearBox()
  for (let i = 0; i < plan.length; i++) {
    const cited = plan[i].split('').filter(Boolean)
    const expected = (cited.length ? cited : ['P']).map((c) => who[c][1]).sort()
    await box().click()
    await ask(String(i + 1).padStart(2, '0'), cited, expected, i === 3 ? '03-duas-citacoes' : '')
    if (i === 16) await shot('04-tres-respostas')
  }

  // An attachment goes only along with the project's own Agent.
  await box().click()
  // A paste, as from the file manager: the file picker of the system cannot be answered from here.
  await box().evaluate((editor, name) => {
    const data = new DataTransfer()
    data.items.add(new File([name + '\n'], name + '.txt', { type: 'text/plain' }))
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, MARK)
  await wait(3000)
  await shot('05-anexo-na-caixa')
  await box().click()
  await cite(who.C[0])
  await page.keyboard.type(' pergunta-21: leia o anexo')
  await wait(700)
  await button(L('Send')).click()
  await wait(4000)
  await shot('05-anexo-so-citado')
  const blocked = await page.getByText(L('A cited Agent receives only text. Remove the attachment to send.')).first().isVisible().catch(() => false)
  check('anexo citando so outro Agente: avisa e nada sai', blocked && !asked.some((a) => a.n === '21') && !(await read()).some((m) => textOf(m).includes('pergunta-21')))
  await box().click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.type(' ')
  await cite(who.P[0])
  await shot('06-anexo-com-o-agente-do-projeto')
  await button(L('Send')).click()
  await until('respostas com anexo', async () => asked.some((a) => a.n === '21' && a.engine === 'Claude Code') && asked.some((a) => a.n === '21' && a.engine === 'Codex'), 90_000).catch((e) => say(String(e.message).slice(0, 200)))
  await wait(6000)
  const got = asked.filter((a) => a.n === '21')
  check('anexo: chega ao Agente do projeto e nao ao citado', got.some((a) => a.engine === 'Claude Code' && a.attachment) && got.some((a) => a.engine === 'Codex') && !got.some((a) => a.engine === 'Codex' && a.attachment), JSON.stringify(got))
  await shot('07-anexo-enviado')

  await openMembers()
  await removeOtto().click()
  await wait(3000)
  check('Membros: Otto tirado', !(await removeOtto().isVisible().catch(() => false)))
  await shot('08-membros-sem-otto')
  await openProject()
  await clearBox()
  await page.keyboard.type('@')
  await wait(1500)
  await shot('09-citar-sem-otto')
  await clearBox()
  // The list may still offer Otto, as any other chat of the person: citing it must not call it.
  await box().click()
  await ask('22', ['O'], ['Claude Code'], '10-otto-tirado-quem-responde')
  await openMembers()
  await addAgent('Otto')
  await openProject()

  for (const [name, locale, theme] of [['claro', 'pt-BR', 'light'], ['escuro', 'pt-BR', 'dark'], ['urdu', 'ur', 'light'], ['urdu-escuro', 'ur', 'dark']]) {
    try {
      texts = words(locale)
      await page.evaluate(([l, t]) => {
        localStorage.setItem('nuphos.locale', l)
        localStorage.setItem('atlas.theme', t)
      }, [locale, theme])
      await openProject()
      await shot(`${name}-1-conversa`)
      await clearBox()
      await page.keyboard.type('@')
      await wait(1500)
      await shot(`${name}-2-citar`)
      await clearBox()
      await cite(who.C[0])
      await page.keyboard.type(' ')
      await cite(who.O[0])
      await shot(`${name}-3-quem-responde`)
      await clearBox()
      await openMembers()
      await shot(`${name}-4-membros`)
      const state = await page.evaluate(() => ({ dir: document.documentElement.dir, light: document.documentElement.classList.contains('light'), over: document.documentElement.scrollWidth - window.innerWidth }))
      check(`tela ${name}`, state.dir === (locale === 'ur' ? 'rtl' : 'ltr') && state.light === (theme === 'light') && state.over <= 0, JSON.stringify(state))
    } catch (e) {
      check(`tela ${name}`, false, String(e).slice(0, 500))
      await shot(`${name}-erro`)
    }
  }
  texts = words('pt-BR')
  await page.evaluate(() => {
    localStorage.setItem('nuphos.locale', 'pt-BR')
    localStorage.setItem('atlas.theme', 'light')
  })
  await nothingNew()
  }
} catch (e) {
  check('roteiro ate o fim', false, String(e?.stack ?? e).slice(0, 1500))
  if (page) {
    await shot('falha')
    if (!existsSync(join(out, 'falha.txt'))) writeFileSync(join(out, 'falha.txt'), await page.locator('body').innerText().catch(() => ''))
  }
}
const messages = results.filter((r) => /^mensagem (0\d|1\d|20) /.test(r.name))
say(`MENSAGENS ${messages.filter((r) => r.ok).length} de ${messages.length} | conferencias ${results.filter((r) => r.ok).length} de ${results.length}`)
stop()
await wait(1500)
process.exit(failures ? 1 : 0)
