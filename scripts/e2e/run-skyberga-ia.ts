import { execFileSync, spawnSync as rodaSync } from 'node:child_process'
import { statSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright-core'

import { signIn } from './desktop-sign-in.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'
import { makeKey, post } from './ia-ponte.mjs'
import { HOSTS, PORT, seen, startSite } from './ia-site.ts'
import type { Page } from 'playwright-core'
import type { Stack } from './stack.ts'

const app = resolve(process.argv[2] ?? '')
const executable = join(app, 'Contents/MacOS/Mexerica')
const root = mkdtempSync(join(tmpdir(), 'mexerica-smoke-'))
const say = (line: string) => console.log(`[live] ${line}`)
type Panel = {
  evaluate: <T>(expression: string) => Promise<T>
  close: () => void
}

for (const directory of ['home', 'app-data/Mexerica', 'session-data'])
  mkdirSync(join(root, directory), { recursive: true, mode: 0o700 })

/** Opened as the Finder does, so macOS asks the app itself, not this script, for the microphone. */
async function openApp(stack: Stack) {
  const [port] = await freePorts(1)
  const env = {
    NUPHOS_E2E: '1',
    MEXERICA_SMOKE_HOME: root,
    NUPHOS_API_URL: stack.apiUrl,
    NUPHOS_CLI_CONFIG: join(root, 'cli.yaml'),
    ELECTRON_ENABLE_LOGGING: '1',
  }

  execFileSync('open', [
    ...['-n', '-a', app, '--stdout', join(artifacts, 'app.log')],
    ...['--stderr', join(artifacts, 'app-errors.log')],
    ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
    ...['--args', '--remote-debugging-address=127.0.0.1', `--remote-debugging-port=${port}`],
    `--user-data-dir=${join(root, 'app-data/Mexerica')}`,
  ])
  const cdp = `http://127.0.0.1:${String(port)}`

  await until('the app', async () => (await fetch(`${cdp}/json/version`)).ok, 90_000)
  const browser = await chromium.connectOverCDP(cdp)
  let page: Page | undefined

  await until('the app window', async () => {
    page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith('app://./index.html'))

    return page
  })
  page!.setDefaultTimeout(45_000)

  return { page: page!, cdp, browser }
}

async function openPanel(cdp: string): Promise<Panel> {
  let address = ''

  await until('the Skyberga panel', async () => {
    const targets = (await (await fetch(`${cdp}/json/list`)).json()) as {
      url: string
      webSocketDebuggerUrl: string
    }[]

    address =
      targets.find(({ url }) => url.includes('skyberga-hud.html'))?.webSocketDebuggerUrl ?? ''

    return address
  })
  const socket = new WebSocket(address)
  const waiting = new Map<number, (value: unknown) => void>()
  let last = 0

  await new Promise((done, fail) => {
    socket.onopen = done
    socket.onerror = fail
  })
  socket.onmessage = ({ data }) => {
    const reply = JSON.parse(String(data)) as { id?: number; result?: { result?: { value?: unknown } } }

    if (reply.id) waiting.get(reply.id)?.(reply.result?.result?.value)
  }

  return {
    evaluate: <T>(expression: string) =>
      new Promise<T>((done, fail) => {
        const id = ++last
        const timeout = setTimeout(() => { waiting.delete(id); fail(new Error('Panel did not answer')) }, 15_000)

        waiting.set(id, (value) => { clearTimeout(timeout); waiting.delete(id); done(value as T) })
        socket.send(
          JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
          }),
        )
      }),
    close: () => socket.close(),
  }
}

/** The server offers Skyberga once it has seen this Mac, which follows the sign-in by a moment. */
async function openSkyberga(page: Page) {
  let last = ''

  await until(
    'Skyberga to open',
    async () => {
      await page.locator('[data-skyberga-entry]').click()
      await page.waitForTimeout(4_000)
      const now = await page.evaluate(async () => {
        const { session, host } = (
          window as unknown as {
            mexericaSkyberga: {
              session: { getSnapshot: () => Promise<{ state: string } | null> }
              host: { availability: () => Promise<string> }
            }
          }
        ).mexericaSkyberga
        const snapshot = await session.getSnapshot()

        return snapshot && snapshot.state !== 'stopped' ? 'open' : host.availability()
      })

      if (now !== last) say(`Skyberga: ${now}`)
      last = now

      return now === 'open'
    },
    120_000,
  )
}

/** A Bot is made with the computers the server has seen by then, so this Mac has to be one. */
async function macSeen(stack: Stack) {
  await until('the server to see this Mac', async () => {
    const response = await fetch(`${stack.apiUrl}/agent/devices`, {
      headers: { authorization: `Bearer ${stack.token}` },
    })
    const answer = await response.text()

    writeFileSync(join(artifacts, 'devices.json'), answer)
    const { devices } = JSON.parse(answer) as {
      devices: { deviceId: string; online?: boolean }[]
    }

    return devices.some(
      ({ deviceId, online }) => online && !stack.agentDeviceIds().includes(deviceId),
    )
  })
}

async function createBot(page: Page) {
  const start = page.getByRole('main').getByRole('button', { name: 'Novo Bot', exact: true })
  const scratch = page.getByRole('button', { name: /^Criar do zero/ })
  const name = page.getByRole('textbox', { name: 'Nome do Bot' })
  await start.or(scratch).or(name).first().waitFor()
  if (await start.isVisible()) await start.click()
  await scratch.or(name).first().waitFor()
  if (await scratch.isVisible()) await scratch.click()
  await name.fill('Bot fictício')
  await page.getByRole('button', { name: 'Criar', exact: true }).click()
  await page.locator('[contenteditable=true]:visible').first().waitFor()
}

let failed = false
const spawnSync: typeof rodaSync = ((c: string, a: string[], o: object = {}) => rodaSync(c, a, { timeout: 20_000, killSignal: 'SIGKILL', ...o })) as never

type Linha = { sessionId?: string; event: string; marker?: string; name?: string; result?: unknown }
const vivo = (nome: string) => spawnSync('pgrep', ['-x', nome]).status === 0
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function espera(ms: number, ok: () => unknown) { const t = Date.now(); while (Date.now() - t < ms) { if (await ok()) return Date.now() - t; await dorme(50) } return -1 }
const estados = (page: Page) => page.evaluate(() => (window as unknown as { __s?: unknown[] }).__s ?? []).catch(() => [])
const vigia = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __s: unknown[]; mexericaSkyberga: { session: { onSnapshot: (f: (s: Record<string, unknown>) => void) => void } } }
  w.__s = []
  w.mexericaSkyberga.session.onSnapshot((s) => w.__s.push([new Date().toISOString().slice(11, 23), s.state, s.pauseReason ?? s.error ?? null, s.mode, s.canResume ?? null]))
})
const carga = () => spawnSync('sysctl', ['-n', 'vm.loadavg']).stdout.toString().trim()
async function abre(panel: Panel) {
  const pausado = () => panel.evaluate("!!document.querySelector('[data-bar-action=resume]')")
  if (await pausado()) say('AVISO estava pausado; ninguem clica: voltou sozinho depois de ' + String(await espera(20_000, async () => !(await pausado()))) + ' ms')
  await panel.evaluate("(() => { document.querySelector('[data-skyberga-bar] [aria-expanded=false]')?.click(); return true })()")
  await dorme(500)
}
async function calma(ms = 120_000) {
  const t = Date.now()
  await espera(ms, async () => { await dorme(3000); return Number(carga().split(' ')[1]) < 6 })
  say('processos ' + spawnSync('ps', ['-Aro', 'pcpu,ucomm']).stdout.toString().split('\n').slice(1, 7).map((l) => l.trim()).join(' | '))
  say('carga ' + carga() + ' depois de ' + String(Date.now() - t) + ' ms')
}
async function pede(panel: Panel, texto: string) {
  await abre(panel)
  if (await espera(30_000, () => panel.evaluate("!!document.querySelector('input[type=text]')")) < 0) {
    say('PAINEL SEM CAIXA ' + (await panel.evaluate<string>("document.body.innerHTML.replace(/<svg.*?<\\/svg>/gs, '').slice(0, 6000)")))
    throw new Error('the panel has no box')
  }
  const t = Date.now()
  await panel.evaluate("(() => { const i = document.querySelector('input[type=text]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, " + JSON.stringify(texto) + "); i.dispatchEvent(new Event('input', { bubbles: true })); return true })()")
  await dorme(80)
  await panel.evaluate("(() => { document.querySelector('input[type=text]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true })()")
  return t
}
const resposta = (panel: Panel) => panel.evaluate<string>("(() => { const r = document.querySelector('[data-skyberga-reply]'); return r ? r.getAttribute('data-skyberga-reply') + '|' + r.innerText : '' })()")
const modo = (panel: Panel) => panel.evaluate<string>("[...document.querySelectorAll('[data-mode]')].map(b => b.getAttribute('data-mode') + ':' + (b.getAttribute('aria-checked') ?? b.getAttribute('aria-pressed') ?? b.getAttribute('data-state'))).join(' ')")
const mesa = join(process.env.HOME ?? '', 'Desktop')
const site = (nome: string, caminho = '') => `http://${nome}.test:${String(PORT)}${caminho}`
const abreSite = (...urls: string[]) => { for (const url of urls) spawnSync('open', ['-a', 'Safari', url]) }
const conta = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const arquivos = (pasta: string) => readdirSync(pasta).filter((nome) => !nome.startsWith('.'))
const comTexto = (pasta: string, nome: RegExp, ...partes: string[]) =>
  arquivos(pasta).some((f) => {
    if (!nome.test(conta(f))) return false
    const lido = conta(spawnSync('textutil', ['-convert', 'txt', '-stdout', join(pasta, f)]).stdout.toString() || readFileSync(join(pasta, f), 'utf8'))

    return partes.every((p) => lido.includes(conta(p)))
  })
if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('Disposable Mac runner only')
try {
  if (!existsSync(executable)) throw new Error('Give the path of the packaged app')
  if (!existsSync('/tmp/ia-mac-key.json')) makeKey((path: string, text: string) => writeFileSync(path, text, { mode: 0o600 }))
  await startSite()
  spawnSync('sudo', ['tee', '-a', '/etc/hosts'], { input: `127.0.0.1 ${HOSTS.join(' ')}\n` })
  await post({ op: 'mark', name: 'ready', data: {} })
  const stack = await startStack()
  const { page, cdp } = await openApp(stack)

  await signIn(page, stack)
  await macSeen(stack)
  await createBot(page)
  await page.evaluate(() => (window as unknown as { mexericaSkyberga: { settings: { update: (p: object) => Promise<unknown> } } }).mexericaSkyberga.settings.update({ enabled: true }))
  await calma(45000)
  await vigia(page)
  abreSite(site('clima'))
  await dorme(12000)
  spawnSync('open',['-a','TextEdit'])
  await dorme(12000)
  for(const name of ['TextEdit','Safari']) spawnSync('pkill',['-x',name])
  await dorme(4000)
  await openSkyberga(page)
  const panel = await openPanel(cdp)

  const mark = async (name: string, data: any) => {
    console.log('HOUR '+name+' '+JSON.stringify(data))
    await post({ op: 'mark', name, data })
  }
  const logged = (n: string) => existsSync(join(root,n)) ? Number(readFileSync(join(root,n),'utf8')) : null
  const engine = () => ({exit:logged('engine-exited'), restarted:logged('engine-restarted')})
  const trace = (from: number) => [...readFileSync(join(artifacts,'app.log'),'utf8').matchAll(/\[probe\] ([a-z]+) (\d{13})([A-Za-z0-9 _-]*)/g)].filter(m=>Number(m[2])>=from&&!['surface','pulse','focus'].includes(m[1])).map(m=>[m[1],Number(m[2]),m[3].trim()]).slice(-175)
  const timed = () => [...readFileSync(join(artifacts,'app.log'),'utf8').matchAll(/\[test-(disconnected|closed|rejoined)\] (?:\d+ )?(\d{13})/g)].map(m=>[m[1],Number(m[2])])
  const restartCount = () => (readFileSync(join(artifacts,'backend.log'),'utf8').match(/openab_runtime\.connected/g)??[]).length
  const started = restartCount()
  const acp = (offset: number) => readFileSync(stack.acpLog).subarray(offset).toString().split('\n').flatMap(l=>{
    if (!l.includes('ia-')) return []
    try { return [JSON.parse(l)] } catch { return [] }
  })
  const emit = (host: string) => seen.ledger.filter(e=>e.host===host).length
  const codes: string[] = []
  const receipts: {n:number, name:RegExp, code:string}[]=[]
  let start = 0, dispatch = 0, n = 0, completed = 0
  const errors: number[]=[]
  const base = 3324
  const initialFiles = new Set(arquivos(mesa))
  const added = () => arquivos(mesa).filter(f=>!initialFiles.has(f))
  const began = Date.now()
  const load = () => Number(carga().split(' ')[1])
  const iosFinished = () => existsSync(join(artifacts,'ios-ended'))
  await mark('panel',{began,load:load(),iosFinished:iosFinished()})
  do {
    n++
    const number = String(base+n)
    const key='L'+number
    const filename='registro'+number
    const which = (n-1)%4
    const chain = which === 0 || which === 2
    const form = which === 1
    const address = 'Alameda das Flores, '+number
    const ticket = site('chamados','/'+key)
    const chat = site('conversas','/?lote='+key)
    const addr = site('loja','/entrega?lote='+key)
    const enrollment = site('escola','/'+key)
    const question = chain
      ? `Abre um chamado em ${ticket} dizendo que a impressora ${key} parou, manda o número do chamado para a Bia em ${chat} e guarda o número em um novo documento de texto na Mesa chamado ${filename}.`
      : form ? `Em ${enrollment} preenche e envia a inscrição: Teste ${number}, teste${number}@exemplo.test, Recife, e nas observações escreve ${key}.`
        : `Guarda o endereço ${address} na página de entrega ${addr} e manda só o número da casa para Caio em ${chat}.`
    const snapshot = async () => page.evaluate(async () => {
      const s=await (window as any).mexericaSkyberga.session.getSnapshot()
      return s ? [s.state,s.pauseReason,s.canResume] : []
    })
    const paused=await snapshot()
    if(paused[0]==='paused_human'||!paused.length){
      await mark('pause',{at:Date.now(),state:paused,load:load(),tunnel:timed()})
      await espera(65000,async()=>{await dorme(1000);const s=await snapshot();return s.length&&s[0]!=='paused_human'})
      const after=await snapshot()
      if(!after.length||after[0]==='paused_human'){
        await mark('halt',{at:Date.now(),state:after,load:load(),tunnel:timed(),engine:engine(),iosFinished:iosFinished(),trace:trace(Date.now()-85000)})
        throw new Error('session did not resume')
      }
    }
    const planned = n===2 ? 'tunnel' : n===18 ? 'safari' : n===28 ? 'engine' : ''
    const from = {forms:seen.forms.length,tickets:seen.tickets.length,messages:seen.messages.length,deliveries:seen.deliveries.length,ledger:seen.ledger.length}
    const before = added()
    const state = (await estados(page)).length
    await mark('setup',{n,kind:chain?'chain':form?'form':'delivery',planned,at:Date.now(),load:load(),iosFinished:iosFinished()})
    if (planned==='safari') {
      const alive = vivo('Safari')
      const result=spawnSync('pkill',['-KILL','-x','Safari'])
      await dorme(1100)
      await mark('safari',{at:Date.now(),alive,killed:result.status===0&&!vivo('Safari')})
    }
    if (planned==='engine') {
      writeFileSync(join(root,'cut-engine'),String(Date.now()))
      await dorme(800)
      await mark('engine',{at:Date.now(),...engine()})
    }
    const cut = planned==='tunnel' ? setInterval(()=>{
      if (seen.forms.length===from.forms) return
      clearInterval(cut)
      writeFileSync(join(root,'drop-after-post'),String(Date.now()))
    },25) : undefined
    const offset=statSync(stack.acpLog).size
    const t=await pede(panel,question)
    let appeared = 0
    const detect = setInterval(()=>{if (!appeared&&chain&&added().some(f=>conta(f).startsWith(filename)))appeared=Date.now()},150)
    if (!start) start=t
    let size=offset
    const fim = await espera(300000, async ()=>{
      const next=statSync(stack.acpLog).size
      if (next===size) { await dorme(100); return false }
      size=next
      return acp(offset).some(l=>l.event==='ia-end'&&l.at>=t)
    })
    if (cut) clearInterval(cut)
    const lista=acp(offset).filter(l=>l.at>=t)
    const calls=lista.filter(l=>l.event==='ia-call')
    const results=lista.filter(l=>l.event==='ia-result')
    const first=calls.find(l=>l.args?.steps?.length)
    const loaded=lista.find(l=>l.event==='ia-turn')
    const answer=lista.find(l=>l.event==='ia-end')
    await dorme(1500)
    const changes=(await estados(page)).slice(state) as any[][]
    const ticketNo=seen.tickets[from.tickets]
    clearInterval(detect)
    const issues=seen.issues.slice(from.tickets)
    const forms=seen.forms.slice(from.forms)
    const messages=seen.messages.slice(from.messages)
    const deliveries=seen.deliveries.slice(from.deliveries)
    const ledger=seen.ledger.slice(from.ledger)
    const name=new RegExp('^'+filename+'(\\.[a-z]+)?$')
    const files=added().filter(f=>!before.includes(f))
    const fileOK=!!(chain&&ticketNo&&files.length===1&&name.test(conta(files[0]))&&comTexto(mesa,name,ticketNo))
    if (fileOK) codes.push(ticketNo)
    if (chain&&ticketNo) receipts.push({n,name,code:ticketNo})
    const messageOK=messages.length===1&&messages[0].to===(chain?'Bia':'Caio')&&messages[0].text.includes(chain?ticketNo:number)
    const entered=forms[0]
    const fieldsOK=forms.length===1&&entered.nome?.includes(number)&&entered.email?.toLowerCase()==='teste'+number+'@exemplo.test'&&/recife/i.test(entered.cidade)&&entered.obs?.includes(key)
    const issueOK=issues.length===1&&issues[0].toUpperCase().includes(key)&&/impressora/i.test(issues[0])
    const deliveryOK=deliveries.length===1&&conta(deliveries[0].endereco??'').includes(conta(address))
    const ok=!!(fim>=0&&answer?.text&&ledger.length===(form?1:2)&&(chain?issueOK&&fileOK&&messageOK:form?fieldsOK:deliveryOK&&messageOK))
    const duplicates=ledger.filter((e,i)=>ledger.findIndex(x=>x.host===e.host)!==i).length
    const states=changes.filter(e=>e[1]==='paused_human'||e[1]==='stopped').map(e=>[e[0],e[1],e[2],e[4]])
    const passed=lista.filter(l=>l.event==='ia-call'&&l.args?.steps?.some((s:any)=>s.ends==='send')).length
    dispatch+=passed
    if(ok)completed++
    else errors.push(n)
    const data={n,nome:(chain?'chain':form?'form':'delivery')+n,certo:ok,at:t,end:Date.now(),totalMs:fim,ateIaMs:loaded?loaded.at-t:null,primeiraAcaoMs:first?first.at-t:null,noMacMs:results.reduce((a,l)=>a+(l.ms??0),0),chamadas:calls.length,terminou:!!answer,pausas:states,planned,priors:ledger.map(e=>[e.host,e.at-t]),duplicates,passed,fileOK,files:files.length,issueOK,messageOK,fieldsOK,deliveryOK,steps:calls.reduce((a,l)=>a+(l.args?.steps?.length??0),0),empty:calls.filter(l=>l.args?.steps?.length===0).length,unknown:results.filter(l=>l.result?.structuredContent?.status==='uncertain').length,bancada:restartCount()!==started,engine:engine(),safari:vivo('Safari'),last:changes.at(-1)?.[1]}
    const textTyped=calls.flatMap(l=>(l.args?.steps??[]).filter((a:any)=>a.action==='type'&&a.role==='AXTextField').map((a:any)=>a.text))
    await mark('verify',{n,appeared,issueExact:chain&&issues.length===1&&textTyped.includes(issues[0])&&issues[0].includes(key)&&/impressora/i.test(issues[0])&&/parou/i.test(issues[0]),addressExact:deliveries.length===1&&deliveries[0].endereco===address,messageExact:messageOK&&messages[0].text===(chain?ticketNo:number),toRightPerson:messages.length===1&&messages[0].to===(chain?'Bia':'Caio')})
    await mark('trace',{n,events:trace(t),state:changes.slice(-10).map(e=>[e[0],e[1],e[2],e[4]])})
    await mark('result',{...data,load:load(),iosFinished:iosFinished(),tunnel:timed().slice(-5),snapshot:await snapshot(),restarts:restartCount()-started})
    if(fim<0) throw new Error('unanswered')
    if(n>=42) break
    await dorme(1000)
  } while (Date.now()-began<4400000)
  const summary={start,end:Date.now(),ms:Date.now()-start,n,completed,errors,dispatch,forms:emit('escola'),tickets:emit('chamados'),messages:emit('conversas'),deliveries:emit('loja'),files:added().length,matched:codes.length,events:seen.ledger.length,uniqueTickets:new Set(seen.tickets).size,uniqueMessages:new Set(seen.messages.map(m=>m.to+':'+m.text)).size,uniqueForms:new Set(seen.forms.map(f=>f.email)).size,uniqueIssues:new Set(seen.issues).size,uniqueDeliveries:new Set(seen.deliveries.map(d=>d.endereco)).size,engine:engine(),tunnel:timed(),restarts:restartCount()-started}
  await mark('hour',summary)
  await mark('finalfiles',{n:receipts.length,matched:receipts.filter(r=>added().filter(f=>r.name.test(conta(f))).length===1&&comTexto(mesa,r.name,r.code)).map(r=>r.n)})
  await post({op:'mark',name:'end',data:{}})
} catch(error) {
  failed=true
  const reason=String((error as Error)?.message).split('\n')[0].replace(/[^A-Za-z ]/g,'').slice(0,48)
  console.log('HOUR abort',reason)
  await post({op:'mark',name:'end',data:{failed,reason}}).catch(()=>{})
} finally {
  spawnSync('pkill',['-KILL','-f',executable])
  await stopAll()
}
process.exit(failed?1:0)
