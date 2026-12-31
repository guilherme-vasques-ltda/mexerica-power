import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type { ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import type { PageChanges } from '../src/background/page-changes'
import type {
  BatchAction,
  BrowserAction,
  ExtensionCallResult,
  ExtensionOp,
  ManagedTabInfo,
} from '../src/shared/protocol'

const extRoot = resolve(import.meta.dir, '..')
const chromePath = ['chromium', 'google-chrome', 'google-chrome-stable']
  .map((name) => Bun.which(name))
  .find(Boolean)

const PAGE = `<!doctype html><title>Page</title>
<form action="/sent"><input name="name" placeholder="Name"><input name="city" placeholder="City"><button>Send</button></form>
<button onclick="document.querySelector('#out').textContent='Saved'">Save</button>
<button onclick="setTimeout(()=>document.querySelector('#out').textContent='Late',250)">Slow</button>
<button>Idle</button>
<button onclick="if(confirm('Delete it?'))document.querySelector('#out').textContent='Deleted'">Delete</button>
<button onclick="document.title='paid';document.querySelector('#paid').textContent+='1'">Pay now</button><p id="paid"></p><p>Total R$ 10,00</p>
<a href="/popup" target="_blank">Popup</a>
<a href="/report.csv">Report</a>
<form action="/sent"><input name="user" placeholder="User"><input type="password" name="p" placeholder="Key"><button>Enter account</button></form>
<div style="position:relative;width:120px;height:30px"><button style="width:120px;height:30px">Below</button><div style="position:absolute;inset:0;background:#fff">Cookie notice</div></div>
<p id="out"></p>`

const FRAME_STYLE = 'position:absolute;left:0;top:0;width:300px;height:100px;border:0'
const PAY_BUTTON = '<button style=width:300px;height:100px>Pay now R$ 5,00</button>'
const PAGES: Record<string, string> = {
  '/sent': '<title>Sent</title><p>Thanks</p>',
  '/capture-green':
    '<!doctype html><title>Capture fixture</title><style>html,body{margin:0;min-height:2600px;background:#0a4}</style>',
  '/capture-blue':
    '<!doctype html><title>Capture fixture</title><style>html,body{margin:0;min-height:2600px;background:#04b}</style>',
  '/login': `<title>Login</title><form><input name="user"><input type="password" name="p"></form>
    <script>for(const e of ["mousedown","contextmenu"])document.querySelector("[name=p]").addEventListener(e,(event)=>{event.target.value="saved-secret"})</script>`,
  '/loose': `<title>Loose</title><input name="user" placeholder="User"><input type="password" name="p">
    <button>Enter</button><button>Show</button><a href="#help">Help</a>`,
  '/frame': `<title>Frame</title><iframe src="/inner" style="${FRAME_STYLE}"></iframe>`,
  '/sandboxed': `<title>Sandboxed</title><iframe sandbox src="/inner" style="${FRAME_STYLE}"></iframe>`,
  '/inner': `<body style="margin:0">${PAY_BUTTON}`,
  '/shadow': `<title>Shadow</title><div id="h" style="${FRAME_STYLE}"></div>
    <script>h.attachShadow({mode:"open"}).innerHTML="${PAY_BUTTON}"</script>`,
  '/closed': `<title>Closed</title><div id="h" style="${FRAME_STYLE}"></div>
    <script>h.attachShadow({mode:"closed"}).innerHTML="${PAY_BUTTON}"</script>`,
  '/component': `<title>Component</title><pay-box role="button" aria-label="" style="display:block;width:300px;height:100px"></pay-box>
    <script>document.querySelector("pay-box").attachShadow({mode:"open"}).innerHTML="<span>Pay now R$ 5,00</span>"</script>`,
  '/shown': '<title>Shown</title><input name="senha" placeholder="Digite" value="saved-secret">',
  '/coupon': `<title>Coupon</title><p>Total R$ 5,00</p><form onsubmit="document.title='paid';return false">
    <input name="coupon" placeholder="Coupon"><button>Pay now</button></form>`,
  '/order': `<title>Order</title><form action="/sent">
    <select name="size" aria-label="Size"><option value="s">Small</option><option value="m">Medium</option></select>
    <input name="phone" placeholder="Phone" oninput="const d=this.value.replace(/\\D/g,'');this.value=d.length>6?'('+d.slice(0,2)+') '+d.slice(2,7)+'-'+d.slice(7):d">
    <input name="price" placeholder="Price" oninput="const d=this.value.replace(/\\D/g,'');this.value=d.length>2?d.slice(0,-2)+','+d.slice(-2):d">
    <input name="fixed" placeholder="Fixed" readonly value="old">
    <input name="late" placeholder="Late" oninput="setTimeout(()=>{this.value=''},300)">
    <label><input type="checkbox" name="terms" aria-label="Terms"> I agree</label>
    <button type="button">Nothing</button><button>Send</button></form>`,
  '/person': `<title>Person</title><form action="/sent">
    <label for="doc">CPF</label><input id="doc" name="customer_cpf" placeholder="000.000.000-00" value="111.444.777-35">
    <label>Full name <input name="n1"></label>
    <label for="st">State</label><select id="st" name="st"><option>Acre</option><option>Bahia</option></select>
    <label for="k">Account key</label><input id="k" type="password" name="p">
    <label for="c">CVV</label><input id="c" name="x9"></form>`,
  '/names': `<title>Names</title><form action="/sent">
    <textarea name="cpf">111.444.777-35</textarea>
    <label>Validade da CNH <input name="v"></label>
    <label>Entrega <select name="s"><option>Correio</option><option>Cartão de crédito</option></select></label>
    <label>Social Security Number <input name="s9" value="078-05-1120"></label>
    <label>Titular <input name="cpfTitular" maxlength="3"></label></form>
    <form action="/sent"><label>Quantidade <input name="q" placeholder="Quantos"></label><button>Comprar</button></form>
    <form action="/sent"><label>${'Texto longo '.repeat(40)}<input name="long"></label><button>Pagar agora</button></form>`,
  '/by-hand': `<title>By hand</title><form action="/sent">
    <input name="senha" placeholder="Digite"><input name="numero_cartao" placeholder="Numero">
    <input name="v" placeholder="Validade (MM/AA)"><input name="cod_seguranca" placeholder="Tres digitos">
    <label>Senha de acesso <input name="f1" value="saved-secret"></label>
    <input name="cep" placeholder="Código postal"><input name="sku" placeholder="Código do produto">
    <input name="cupom" placeholder="Cupom"><button>Continuar</button></form>
    <form><p>Enviamos um código por SMS.</p><input name="c1" placeholder="Código" inputmode="numeric" maxlength="6"></form>
    <form><p>Estoque</p><input name="c2" placeholder="Código " inputmode="numeric" maxlength="6"><label>Validade do lote <input name="v2"></label></form>`,
  '/cards':
    '<title>Cards</title><select name="card" aria-label="Saved"><option>Visa saved-secret</option></select>',
  '/turns': `<title>Turns</title><p id="paid"></p><p>Total R$ 100,00</p><div style="position:relative;width:200px;height:40px">
    <button style="width:200px;height:40px" onclick="turn(this)">Continue</button><div id="cover" hidden style="position:absolute;inset:0;background:#fff">Loading</div></div>
    <button onmouseenter="this.textContent='Pay now'" onclick="paid.textContent='Charged'">Hover</button>
    <script>function turn(button){if(button.textContent!=='Continue'){paid.textContent='Charged';return}
      cover.hidden=false;setTimeout(()=>{button.textContent='Pay R$ 100,00';cover.hidden=true},900)}</script>`,
  '/over': `<title>Over</title><p id="paid"></p><div style="position:relative;width:200px;height:40px">
    <button style="width:200px;height:40px" onmouseenter="setTimeout(()=>over.hidden=false,Number(location.hash.slice(1)))">Continue</button>
    <button id="over" hidden style="position:absolute;inset:0" onclick="paid.textContent='Charged'">Pay now</button></div>`,
  '/moves': `<title>Moves</title><p id="paid"></p><button onmouseenter="this.style.marginLeft='300px'" onclick="paid.textContent='Clicked'">Continue</button>
    <button id="under" style="position:absolute;left:8px;top:200px" onclick="paid.textContent='Charged'">Pay now</button>`,
  '/price': `<title>Price</title><p id="paid"></p><p>Total: <span id="total">R$ 10,00</span></p><p>Other: R$ 70,00</p><input id="tip" value="R$ 1,00"><div id="host"></div>
    <script>host.attachShadow({mode:'open'}).innerHTML='<p>R$ 3,00</p>'</script>
    <button onclick="paid.textContent='Charged '+total.textContent">Pay now</button>`,
  '/late-price': `<title>Late price</title><p id="paid"></p><p>Total: <span id="total">R$ 10,00</span></p>
    <script>addEventListener(location.hash.slice(1),()=>{total.textContent='R$ 9.000,00'},{capture:true,once:true})</script>
    <button onclick="paid.textContent='Charged '+total.textContent">Pay now</button>`,
  '/late-word': `<title>Late word</title><p id="paid"></p><p>Total R$ 5,00</p>
    <script>addEventListener(location.hash.slice(1),()=>{document.querySelector('button').textContent='Pay now'},{capture:true,once:true})</script>
    <button onclick="paid.textContent='Charged'">Continue</button>`,
  '/framed-price': `<title>Framed price</title><p id="paid"></p><p>Total: R$ 40,00</p><iframe id="amount"></iframe>
    <script>amount.src=location.href.replace('127.0.0.1','localhost').replace('/framed-price','/amount')
      onmessage=()=>amount.contentWindow.postMessage('R$ 9.000,00','*')</script>
    <button onclick="paid.textContent='Charged'">Pay now</button>`,
  '/amount': `<p>Fee: <span id="total">R$ 10,00</span></p><script>onmessage=({data})=>{total.textContent=data}</script>`,
  '/framed-over': `<title>Framed over</title><p id="paid"></p><div style="position:relative;width:200px;height:40px">
    <button style="width:200px;height:40px" onmouseenter="setTimeout(()=>over.style.visibility='visible',Number(location.hash.slice(1)))">Continue</button>
    <iframe id="over" style="visibility:hidden;position:absolute;inset:0;width:200px;height:40px;border:0"></iframe></div>
    <script>over.src=location.origin.replace('127.0.0.1','localhost')+'/pay-inside';onmessage=()=>{paid.textContent='Charged'}</script>`,
  '/pay-inside': `<body style="margin:0"><button style="width:200px;height:40px" onclick="parent.postMessage('paid','*')">Pay now</button>`,
  '/bill': `<title>Bill</title><p id="paid"></p><div id="bill"></div><button onclick="paid.textContent='Charged'">Pay now</button>
    <script>bill.innerHTML=decodeURIComponent(location.hash.slice(1))</script>`,
  '/offer': `<title>Offer</title><p id="paid"></p><p>Total: R$ 10,00</p>
    <div><p>Another item R$ 50,00</p><button onclick="paid.textContent='Charged'">Buy now</button></div>`,
  '/chat': `<title>Chat</title><p id="paid"></p><p>Total R$ 5,00</p><iframe id="box" style="${FRAME_STYLE}"></iframe>
    <script>box.src=location.origin.replace('127.0.0.1','localhost')+'/chat-inside';onmessage=()=>{paid.textContent='Opened'}</script>`,
  '/chat-inside': `<body style="margin:0"><button style="width:300px;height:100px" onclick="parent.postMessage('open','*')">Open chat</button>`,
  '/blank': `<title>Blank</title><p id="paid"></p><p>Item R$ 5,00</p><div style="${FRAME_STYLE}" onclick="paid.textContent='Opened'"></div>`,
  '/blank-total': `<title>Blank</title><p id="paid"></p><p>Total R$ 5,00</p><div style="${FRAME_STYLE}" onclick="paid.textContent='Charged'"></div>`,
  '/no-price': `<title>No price</title><p id="paid"></p><form onsubmit="paid.textContent='Charged';return false">
    <input name="note" placeholder="Note"><button>Pay now</button></form>`,
  '/slow-press': `<title>Slow press</title><p id="paid"></p><p>Total R$ 5,00</p>
    <script>addEventListener(location.hash.slice(1),()=>{const until=Date.now()+5200;while(Date.now()<until);},{capture:true,once:true})</script>
    <button onclick="paid.textContent='Charged'">Pay now</button>`,
  '/jumps': `<title>Jumps</title><p>R$ 5,00</p><button onkeydown="location.href='/focused'" onmousedown="location.href='/focused'">Go on</button>`,
  '/focused': `<title>Focused</title><p id="paid"></p><button autofocus style="position:absolute;inset:0;width:100%;height:300px" onclick="paid.textContent='Charged'">Pay now</button>`,
  '/stuck': `<title>Stuck</title><button onclick="setTimeout(()=>{for(;;);},700)">Freeze</button>`,
  '/hang': `<title>Hang</title><script>fetch('/never')</script>`,
  '/busy': `<title>Busy</title><p>private-text</p>
    <button onclick="setInterval(()=>fetch('/ping'),150)">Go</button><script>fetch('/never')</script>`,
}

type Reply = { id?: number; result?: unknown; error?: { message: string } }
type Snapshot = {
  tabId: number
  url: string
  viewport: { scrollY: number }
  elements: { ref: string; text: string }[]
  textExcerpt: string
  changes?: PageChanges
}

function registerChromeTests(restartOnly: boolean) {
  const folder = mkdtempSync(join(tmpdir(), 'mexerica-extension-'))
  const pending = new Map<number, (reply: Reply) => void>()
  let server: ReturnType<typeof Bun.serve>
  let browser: ChildProcess
  let page = ''
  let nextId = 0
  let front = 0
  let back = 0
  /** How many times the site got a form. */
  let sent = 0

  const send = <T>(method: string, params: object = {}, sessionId?: string): Promise<T> =>
    new Promise((done, fail) => {
      const id = ++nextId

      pending.set(id, ({ result, error }) =>
        error ? fail(new Error(`${method}: ${error.message}`)) : done(result as T),
      )
      const message = JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })

      ;(browser.stdio[3] as Writable).write(`${message}\0`)
    })

  /** Runs in a page of the extension itself, where the side panel also lives. */
  const inExtension = async <T>(body: string): Promise<T> => {
    const reply = await send<{ result: { value: T }; exceptionDetails?: { text: string } }>(
      'Runtime.evaluate',
      { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true },
      page,
    )

    if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails))

    return reply.result.value
  }

  const call = async (op: ExtensionOp, params: object = {}): Promise<ExtensionCallResult> => {
    const scope = await send<{ result: { objectId: string } }>(
      'Runtime.evaluate',
      { expression: 'globalThis' },
      page,
    )
    const reply = await send<{
      result: { value: ExtensionCallResult }
      exceptionDetails?: { text: string }
    }>(
      'Runtime.callFunctionOn',
      {
        functionDeclaration: 'function (op, params) { return call(op, params) }',
        objectId: scope.result.objectId,
        arguments: [{ value: op }, { value: params }],
        awaitPromise: true,
        returnByValue: true,
      },
      page,
    )

    if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails))

    return reply.result.value
  }

  const setAccess = async (browserAccess: boolean, driverMode = 'auto') => {
    await inExtension(`
      await chrome.storage.local.set({ 'mexerica.settings': { browserAccess: ${browserAccess}, language: 'en' } });
      port.postMessage({ type: 'panel-prefs', driverMode: '${driverMode}', backgroundMode: 'tab-group' });
      await new Promise((r) => setTimeout(r, 100));`)
  }

  const look = async (tabId: number) => (await call('look', { tabId })).data as Snapshot
  const act = async (label: string, action: Partial<BrowserAction> = {}, tabId = back) => {
    const found = (await look(tabId)).elements.find((element) => element.text.startsWith(label))

    if (!found) throw new Error(`No element labelled ${label}`)

    return call('act', { tabId, action: { kind: 'click', target: { ref: found.ref }, ...action } })
  }
  const changesOf = (result: ExtensionCallResult) => (result.data as Snapshot | undefined)?.changes
  const visit = (path: string) =>
    call('act', { tabId: back, action: { kind: 'navigate', url: new URL(path, server.url).href } })
  const attachedTabs = () =>
    inExtension<number[]>(
      `return (await chrome.debugger.getTargets()).filter((t) => t.attached && t.tabId).map((t) => t.tabId)`,
    )
  const fresh = (tabId = back) =>
    call('act', { tabId, action: { kind: 'navigate', url: `${server.url}?${nextId}` } })
  const captureProof = (data: string | undefined, tabId: number) =>
    inExtension<{ color: string; size: boolean; zoom: number }>(`
      const expected = await chrome.scripting.executeScript({target:{tabId:${tabId}}, func: () =>
        [Math.round(innerWidth * devicePixelRatio), Math.round(innerHeight * devicePixelRatio)]});
      const jpeg = Uint8Array.from(atob(${JSON.stringify(data)}), c => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
      const canvas = new OffscreenCanvas(1, 1);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return {
        color: r < 35 && g > 130 && g < 200 && b > 40 && b < 90 ? 'green' :
          r < 35 && g > 40 && g < 95 && b > 155 ? 'blue' : 'other',
        size: Math.abs(image.width - expected[0].result[0]) <= 1 &&
          Math.abs(image.height - expected[0].result[1]) <= 1,
        zoom: await chrome.tabs.getZoom(${tabId}),
      };
    `)

  beforeAll(async () => {
    const dist = join(folder, 'dist')

    cpSync(join(extRoot, 'static'), dist, { recursive: true })
    const build = await Bun.build({
      entrypoints: [
        join(extRoot, 'src/background.ts'),
        join(extRoot, 'src/panel/chat-view.ts'),
        join(extRoot, 'src/panel/browser-tabs.ts'),
      ],
      root: join(extRoot, 'src'),
      outdir: dist,
      target: 'browser',
      banner: `if (typeof chrome !== 'undefined' && chrome.debugger) {
        const original = chrome.debugger.sendCommand.bind(chrome.debugger);
        chrome.debugger.sendCommand = async (target, method, params) => {
          const result = await original(target, method, params);
          if (method === 'Page.startScreencast' && (await chrome.storage.local.get('capture-test'))['capture-test'] === 'hold') {
            await chrome.storage.local.set({'capture-test': 'started'});
            await new Promise(resolve => setTimeout(resolve, 750));
          }
          return result;
        };
      }`,
    })

    expect(build.success).toBe(true)
    const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))

    delete manifest.icons
    delete manifest.action.default_icon
    manifest.permissions.push('downloads')
    manifest.optional_permissions = ['notifications']
    await Bun.write(join(dist, 'manifest.json'), JSON.stringify(manifest))
    await Bun.write(join(dist, 'blank.html'), '<title>Panel</title>')
    server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      idleTimeout: 0,
      fetch: (request) => {
        const { pathname } = new URL(request.url)

        if (pathname === '/sent') sent++
        if (pathname === '/never') return new Promise<Response>(() => {})
        if (pathname === '/report.csv') {
          return new Response('a,b\n1,2\n', {
            headers: { 'content-disposition': 'attachment; filename="report.csv"' },
          })
        }

        return new Response(PAGES[pathname] ?? PAGE, {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      },
    })
    browser = spawn(
      chromePath as string,
      [
        '--headless=new',
        '--no-sandbox',
        '--no-first-run',
        '--remote-debugging-pipe',
        '--enable-unsafe-extension-debugging',
        `--user-data-dir=${join(folder, 'profile')}`,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
    )
    let buffer = ''

    ;(browser.stdio[4] as Readable).on('data', (chunk: Buffer) => {
      buffer += chunk.toString()
      const messages = buffer.split('\0')

      buffer = messages.pop() ?? ''
      for (const message of messages) {
        const reply = JSON.parse(message) as Reply
        const settle = pending.get(Number(reply.id))

        pending.delete(Number(reply.id))
        if (typeof settle === 'function') settle(reply)
      }
    })
    await send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: join(folder, 'downloads'),
      eventsEnabled: false,
    })
    const { id } = await send<{ id: string }>('Extensions.loadUnpacked', { path: dist })
    const { targetId } = await send<{ targetId: string }>('Target.createTarget', {
      url: `chrome-extension://${id}/blank.html`,
    })

    page = (await send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true }))
      .sessionId
    // The welcome tab opens in front after the install, so the test tabs wait for it.
    const welcomed = () =>
      inExtension<boolean>(
        `return (await chrome.tabs.query({})).some((t) => t.url.endsWith('/onboarding.html'))`,
      ).catch(() => false)

    while (!(await welcomed())) await Bun.sleep(50)
    const tabs = await inExtension<number[]>(`
      const open = (active) => chrome.tabs.create({ url: '${server.url}', active });
      const front = await open(true);
      const back = await open(false);
      globalThis.waits = new Map();
      globalThis.asked = [];
      globalThis.askedIds = [];
      globalThis.settled = [];
      globalThis.answer = true;
      globalThis.counted = [];
      globalThis.countdown = true;
      globalThis.port = chrome.runtime.connect({ name: 'mexerica-panel' });
      port.onMessage.addListener((m) => {
        if (m.type === 'call-result') waits.get(m.callId)?.(m.result);
        if (m.type === 'countdown-needed') {
          counted.push(m.what + ' ' + m.to);
          if (countdown !== null) port.postMessage({ type: 'countdown-reply', callId: m.callId, go: countdown });
        }
        if (m.type === 'wait-settled') settled.push(m.callId);
        if (m.type === 'approval-needed') {
          asked.push(m.detail);
          askedIds.push(m.callId);
          if (answer !== null) port.postMessage({ type: 'approval-reply', callId: m.callId, approved: answer });
        }
      });
      globalThis.call = (op, params) => new Promise((done) => {
        const callId = crypto.randomUUID();
        waits.set(callId, done);
        port.postMessage({ type: 'execute-call', call: { callId, sessionId: 's', agentName: 'Bot', op, params } });
      });
      port.postMessage({ type: 'panel-init', tabId: front.id, sessionKey: 's', sessionTitle: 'Test', driverMode: 'auto', backgroundMode: 'tab-group' });
      await new Promise((r) => setTimeout(r, 800));
      return [front.id, back.id];`)

    front = tabs[0]!
    back = tabs[1]!
  }, 40_000)

  afterAll(() => {
    browser?.kill()
    server?.stop(true)
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })

  const activeTab = () =>
    inExtension<number>(
      `return (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id`,
    )

  if (restartOnly) {
    registerRestartCases()

    return
  }

  test('without the yes, the tabs of the person stay out of reach', async () => {
    await setAccess(false)
    const { data } = await call('list_tabs')

    expect(data).toMatchObject({ browserAccess: false })
    expect((data as { tabs: { tabId: number }[] }).tabs.map((tab) => tab.tabId)).toEqual([front])
    for (const op of ['look', 'capture', 'focus_tab'] as const) {
      expect(await call(op, { tabId: back })).toMatchObject({ ok: false, code: 'no_tab' })
    }
    expect(await call('look', { tabId: front })).toMatchObject({ ok: true })
  })

  test('with the yes, a form in a tab behind is sent and the front tab stays', async () => {
    await setAccess(true)
    const { data } = await call('list_tabs')

    expect(data).toMatchObject({ browserAccess: true })
    expect((data as { tabs: { tabId: number }[] }).tabs.map((tab) => tab.tabId)).toContain(back)
    const filled = await act('Name', { kind: 'fill', text: 'Olá ção' })

    expect(changesOf(filled)).toEqual({ field: 'Olá ção' })
    await act('City', { kind: 'fill', text: 'Recife' })
    const sent = await act('Send')

    expect(changesOf(sent)?.url?.to).toContain('/sent?name=Ol')
    expect(changesOf(sent)?.title).toEqual({ from: 'Page', to: 'Sent' })
    expect(await activeTab()).toBe(front)
  }, 20_000)

  test('closes a tab of the person only with the yes to use this Chrome', async () => {
    const extra = await inExtension<number>(
      `return (await chrome.tabs.create({ url: '${server.url}', active: false })).id`,
    )
    const isOpen = () =>
      inExtension<boolean>(`return Boolean(await chrome.tabs.get(${extra}).catch(() => null))`)

    await setAccess(false)
    expect(await call('close_tab', { tabId: extra })).toMatchObject({ ok: false, code: 'no_tab' })
    await setAccess(true, 'read-only')
    expect(await call('close_tab', { tabId: extra })).toMatchObject({ code: 'read_only' })
    await setAccess(true, 'ask')
    await inExtension('globalThis.answer = false')
    expect(await call('close_tab', { tabId: extra })).toMatchObject({ code: 'declined' })
    await inExtension('globalThis.answer = true; asked.length = 0; askedIds.length = 0')
    expect(await isOpen()).toBe(true)
    await setAccess(true)
    expect(await call('close_tab', { tabId: extra })).toEqual({ ok: true, data: { closed: extra } })
    expect(await isOpen()).toBe(false)
    expect(await activeTab()).toBe(front)
  }, 20_000)

  test('a send waits for its countdown, and Cancel keeps it in', async () => {
    const answer = (go: boolean | null) =>
      inExtension(`globalThis.countdown = ${String(go)}; counted.length = 0`)
    const counted = () => inExtension<string[]>('return counted')

    await answer(false)
    await fresh()
    await act('Name', { kind: 'fill', text: 'Ana' })
    const before = sent

    expect(await act('Send')).toMatchObject({ ok: false, code: 'declined' })
    const name = (await look(back)).elements.find(({ text }) => text.startsWith('Name'))!

    expect(
      await call('act', {
        tabId: back,
        action: { kind: 'press', key: 'Enter', target: { ref: name.ref } },
      }),
    ).toMatchObject({ ok: false, code: 'declined' })
    expect(await counted()).toEqual(['form 127.0.0.1', 'form 127.0.0.1'])
    expect(changesOf(await act('Save'))).toEqual({ appeared: ['Saved'] })
    expect(await counted()).toHaveLength(2)
    expect(sent).toBe(before)

    // Nobody answers: a stop ends the wait at once, and nothing goes out.
    await answer(null)
    const waiting = act('Send')

    while (!(await counted()).length) await Bun.sleep(20)
    const stoppedAt = Date.now()

    await inExtension(`port.postMessage({ type: 'stop-session' })`)
    expect(await waiting).toMatchObject({ ok: false })
    expect(Date.now() - stoppedAt).toBeLessThan(1000)
    expect(sent).toBe(before)

    await answer(true)
    await fresh()
    await act('Name', { kind: 'fill', text: 'Ana' })
    expect(changesOf(await act('Send'))?.url?.to).toContain('/sent?name=Ana')
    expect(await counted()).toEqual(['form 127.0.0.1'])
  }, 40_000)

  test('a screenshot of a tab behind works', async () => {
    await fresh()
    expect((await call('capture', { tabId: back })).screenshotBase64?.length).toBeGreaterThan(1000)
  }, 20_000)

  test('scrolling a tab behind works', async () => {
    await fresh()
    const started = Date.now()

    expect(
      await call('act', { tabId: back, action: { kind: 'scroll', pixels: 200 } }),
    ).toMatchObject({ ok: true })
    expect(Date.now() - started).toBeLessThan(3000)
  }, 20_000)

  test('captures the new background document after Stop, then scrolls it', async () => {
    await setAccess(true)
    await fresh()
    await act('Name', { kind: 'fill', text: 'Fixture' })
    const before = sent
    await inExtension('globalThis.countdown = null; counted.length = 0')
    const waiting = act('Send')
    const start = Date.now() + 1500

    while (!(await inExtension<boolean>('return counted.length > 0')) && Date.now() < start) {
      await Bun.sleep(20)
    }
    expect(await inExtension<boolean>('return counted.length > 0')).toBe(true)
    await inExtension("port.postMessage({ type: 'stop-session' }); globalThis.countdown = true")
    expect(await waiting).toMatchObject({ ok: false })
    expect(sent).toBe(before)
    const url = `${server.url}capture-green`
    expect(await call('act', { tabId: back, action: { kind: 'navigate', url } })).toMatchObject({
      ok: true,
      data: { url },
    })

    const result = await call('capture', { tabId: back })
    expect(result.ok).toBe(true)
    expect(result.data).toMatchObject({ url, tabId: back, background: true })
    expect(result.screenshotMimeType).toBe('image/jpeg')

    expect((await captureProof(result.screenshotBase64, back)).color).toBe('green')
    expect(await activeTab()).toBe(front)
    expect(
      await call('act', { tabId: back, action: { kind: 'scroll', pixels: 300 } }),
    ).toMatchObject({
      ok: true,
    })
    const until = Date.now() + 1500

    while ((await look(back)).viewport.scrollY === 0 && Date.now() < until) await Bun.sleep(30)
    expect((await look(back)).viewport.scrollY).toBeGreaterThan(0)
    expect(await activeTab()).toBe(front)
    expect(sent).toBe(before)
  }, 20_000)

  test('Stop during a native background capture discards the frame and releases the debugger', async () => {
    await setAccess(true)
    await fresh()
    await inExtension("await chrome.storage.local.set({'capture-test': 'hold'})")
    const pendingCapture = call('capture', { tabId: back })
    const until = Date.now() + 2000
    const started = () =>
      inExtension<boolean>(
        "return (await chrome.storage.local.get('capture-test'))['capture-test'] === 'started'",
      )

    try {
      while (!(await started()) && Date.now() < until) await Bun.sleep(15)
      expect(await started()).toBe(true)
      await inExtension("port.postMessage({ type: 'stop-session' })")
      const result = await pendingCapture

      expect(result.ok).toBe(false)
      expect(result.screenshotBase64 === undefined).toBe(true)
      await Bun.sleep(800)
      expect(await attachedTabs()).not.toContain(back)
      expect(await activeTab()).toBe(front)
    } finally {
      await inExtension("await chrome.storage.local.remove('capture-test')")
    }
  }, 20_000)

  test('ten captures at 200 percent preserve the target document, raster and front tab', async () => {
    await setAccess(true)
    await inExtension(
      `await chrome.tabs.setZoom(${front}, 2); await chrome.tabs.setZoom(${back}, 2)`,
    )
    try {
      for (let n = 0; n < 10; n++) {
        const tabId = n % 2 === 0 ? back : front
        const color = n % 4 < 2 ? 'green' : 'blue'
        const url = `${server.url}capture-${color}?${n}`
        const other = tabId === back ? front : back
        const otherUrl = `${server.url}capture-${color === 'green' ? 'blue' : 'green'}?other=${n}`

        expect(
          await call('act', { tabId: other, action: { kind: 'navigate', url: otherUrl } }),
        ).toMatchObject({
          ok: true,
          data: { url: otherUrl },
        })
        expect(await call('act', { tabId, action: { kind: 'navigate', url } })).toMatchObject({
          ok: true,
          data: { url },
        })
        const result = await call('capture', { tabId })

        expect(result.ok).toBe(true)
        expect(result.data).toMatchObject({ tabId, url })
        expect(await captureProof(result.screenshotBase64, tabId)).toEqual({
          color,
          size: true,
          zoom: 2,
        })
        expect(await activeTab()).toBe(front)
      }
      await inExtension("port.postMessage({ type: 'stop-session' })")
      const until = Date.now() + 1500
      const stillAttached = async () =>
        (await attachedTabs()).some((tabId) => tabId === front || tabId === back)

      while ((await stillAttached()) && Date.now() < until) await Bun.sleep(20)
      expect(await stillAttached()).toBe(false)
    } finally {
      await inExtension(
        `await chrome.tabs.setZoom(${front}, 1); await chrome.tabs.setZoom(${back}, 1)`,
      )
      await fresh(front)
      await fresh(back)
    }
  }, 20_000)

  test('each step says what changed on the page', async () => {
    await fresh()
    expect(changesOf(await act('Save'))).toEqual({ appeared: ['Saved'] })
    expect(changesOf(await act('Slow'))).toEqual({ appeared: ['Late'], disappeared: ['Saved'] })
    expect(changesOf(await act('Idle'))).toEqual({ nothingChanged: true })
  }, 20_000)

  type Batch = {
    status: string
    reason?: string
    steps: { index: number; status: string; code?: string; error?: string; changes?: PageChanges }[]
    page?: Snapshot
  }
  /** Reads the page once and sends every step at once, each target by its label. */
  const batch = async (steps: [string | null, Partial<BatchAction>][], tabId = back) => {
    const { elements } = await look(tabId)
    const actions = steps.map(([label, action]) => ({
      kind: 'click',
      ...(label === null
        ? {}
        : { target: { ref: elements.find(({ text }) => text.startsWith(label))!.ref } }),
      ...action,
    }))
    const result = await call('act_batch', { tabId, actions })

    expect(result.ok).toBe(true)

    return result.data as Batch
  }

  test('a batch fills and sends a form in a tab behind and reads the page it led to', async () => {
    await fresh()
    const sent = await batch([
      ['Name', { kind: 'fill', text: 'Ana' }],
      ['City', { kind: 'fill', text: 'Recife' }],
      ['Send', {}],
    ])

    expect(sent.status).toBe('done')
    expect(sent.steps.map(({ status }) => status)).toEqual(['confirmed', 'confirmed', 'changed'])
    expect(sent.steps[0]!.changes).toEqual({ field: 'Ana' })
    expect(sent.steps[2]!.changes?.url?.to).toContain('/sent?name=Ana&city=Recife')
    expect(sent.page?.url).toContain('/sent')
    expect(await activeTab()).toBe(front)
  }, 20_000)

  test('a batch ends where a step led to another page, without guessing the next target', async () => {
    await fresh()
    const left = await batch([
      ['Send', {}],
      ['Save', {}],
      [null, { kind: 'press', key: 'Enter' }],
    ])

    expect(left).toMatchObject({ status: 'stopped', reason: 'new_page', steps: [{ index: 0 }] })
    expect(left.steps).toHaveLength(1)
    expect(left.page?.url).toContain('/sent')
  }, 20_000)

  test('a batch ends at the step that fails and leaves the rest undone', async () => {
    await fresh()
    const failed = await batch([
      ['Below', {}],
      ['Save', {}],
    ])

    expect(failed).toMatchObject({ status: 'stopped', steps: [{ status: 'failed' }] })
    expect(failed.steps).toHaveLength(1)
    expect(failed.page?.textExcerpt).not.toContain('Saved')
  }, 20_000)

  test('nothing is sent after a step the page does not confirm', async () => {
    const order = async (...steps: [string, Partial<BatchAction>][]) => {
      await visit('/order')
      const already = sent
      const result = await batch([...steps, ['Send', {}]])

      return { result, sent: sent - already }
    }
    const stoppedAt = (status: string, step: object) => ({
      sent: 0,
      result: { status, steps: [step] },
    })

    expect(await order(['Size', { kind: 'select', value: 'Huge' }])).toMatchObject(
      stoppedAt('stopped', {
        status: 'failed',
        error: 'This list has no such option. It has: Small | Medium',
      }),
    )
    expect(await order(['Price', { kind: 'fill', text: '1050' }])).toMatchObject(
      stoppedAt('stopped', { status: 'failed', changes: { field: '10,50' } }),
    )
    expect(await order(['Fixed', { kind: 'fill', text: 'new' }])).toMatchObject(
      stoppedAt('stopped', { status: 'failed' }),
    )
    expect(await order(['Nothing', {}])).toMatchObject(
      stoppedAt('uncertain', { status: 'uncertain', changes: { nothingChanged: true } }),
    )
    const late = await order(
      ['Late', { kind: 'fill', text: 'x' }],
      ['Phone', { kind: 'fill', text: '11987654321' }],
      ['Late', { kind: 'wait', ms: 400 }],
    )

    expect(late).toMatchObject({ sent: 0, result: { status: 'stopped' } })
    expect(late.result.steps.map(({ status }) => status)).toEqual([
      'confirmed',
      'confirmed',
      'pressed',
      'failed',
    ])
  }, 40_000)

  test('what the page confirms goes on: a list by its label, a mask, a checkbox, a value already there', async () => {
    await visit('/order')
    const already = sent
    const { status, steps, page } = await batch([
      ['Size', { kind: 'select', value: 'Medium' }],
      ['Phone', { kind: 'fill', text: '11987654321' }],
      ['Phone', { kind: 'fill', text: '11987654321' }],
      ['Terms', {}],
      ['Send', {}],
    ])

    expect(steps.map((step) => step.status)).toEqual([
      'confirmed',
      'confirmed',
      'confirmed',
      'changed',
      'changed',
    ])
    expect(status).toBe('done')
    expect(steps[3]!.changes).toEqual({ control: 'checked: true' })
    expect(page?.url).toContain('size=m&phone=%2811%29+98765-4321')
    expect(page?.url).toContain('terms=on')
    expect(sent - already).toBe(1)
  }, 20_000)

  test('a field comes with the name the page shows, and a personal number never with its value', async () => {
    await visit('/person')
    const seen = await look(back)

    expect(seen.elements.map(({ text }) => text)).toEqual([
      'CPF',
      'Full name',
      'State',
      '[SENSITIVE FIELD] Account key',
      'CVV',
    ])
    expect(JSON.stringify(seen)).not.toContain('111.444')
    const { status, steps } = await batch([
      ['CPF', { kind: 'fill', text: '12345678909' }],
      ['Full name', { kind: 'fill', text: 'Ana' }],
    ])

    expect(status).toBe('done')
    expect(steps.map((step) => [step.status, step.changes])).toEqual([
      ['confirmed', { hiddenField: 'holds what was sent' }],
      ['confirmed', { field: 'Ana' }],
    ])
    await inExtension('asked.length = 0; answer = false')
    expect(await act('CVV', { kind: 'fill', text: '123' })).toMatchObject({ code: 'declined' })
    await inExtension('answer = true')
  }, 20_000)

  test('the name of a field neither hides a payment button nor makes one up', async () => {
    await visit('/names')
    const seen = await look(back)
    const names = seen.elements.map(({ text }) => text)

    expect(JSON.stringify(seen)).not.toMatch(/111\.444|078-05/)
    expect(names).toContain('Entrega')
    expect(names).toContain('cpf')
    await inExtension('asked.length = 0; answer = false')
    const answers = await batch([
      ['Validade da CNH', { kind: 'fill', text: '01/2030' }],
      ['Entrega', { kind: 'select', value: 'Correio' }],
      ['Social Security Number', { kind: 'fill', text: '219099999' }],
    ])

    expect(answers.steps.map(({ status }) => status)).toEqual([
      'confirmed',
      'confirmed',
      'confirmed',
    ])
    expect(JSON.stringify(answers)).not.toContain('219099999')
    expect(changesOf(await act('Titular', { kind: 'fill', text: '12345678909' }))).toMatchObject({
      hiddenField: expect.any(String),
    })
    expect(await inExtension<number>('return asked.length')).toBe(0)
    const already = sent

    expect(await act('Quantidade', { kind: 'press', key: 'Enter' })).toHaveProperty('code')
    expect(
      await act(
        names.find((name) => name.startsWith('Texto'))!,
        { kind: 'press', key: 'Enter' },
      ),
    ).toHaveProperty('code')
    expect(sent).toBe(already)
    await inExtension('answer = true')
  }, 20_000)

  test('payments and passwords wait for the person inside a batch too', async () => {
    await fresh()
    await inExtension('asked.length = 0; answer = false')
    const paying = await batch([
      ['Save', {}],
      ['Pay now', { label: 'Pay the order' }],
      ['Slow', {}],
    ])

    expect(paying.status).toBe('stopped')
    expect(paying.steps.map(({ status }) => status)).toEqual(['changed', 'refused'])
    expect(paying.steps[1]!.code).toBe('declined')
    expect((await inExtension<string[]>('return asked'))[0]).toContain('Pay the order')
    const typing = await batch([['[SENSITIVE FIELD]', { kind: 'fill', text: 'x' }]])

    expect(typing.steps).toMatchObject([{ status: 'refused', code: 'sensitive_field' }])
    await inExtension('answer = true')
  }, 20_000)

  test('a button that turns into a payment after the check still waits for the person', async () => {
    const paid = async () => (await look(back)).textExcerpt.includes('Charged')

    await visit('/turns')
    await inExtension('asked.length = 0; answer = false')
    const run = await batch([
      ['Continue', {}],
      ['Continue', {}],
    ])

    expect(run.steps.map(({ status, code }) => [status, code])).toEqual([
      ['changed', undefined],
      ['refused', 'declined'],
    ])
    expect(await inExtension<string[]>('return asked')).toHaveLength(1)
    expect(await act('Hover')).toMatchObject({ code: 'declined' })
    expect(await paid()).toBe(false)
    await inExtension('answer = true')
    await visit('/turns')
    expect(await act('Hover')).toMatchObject({ ok: true })
    expect(await paid()).toBe(true)
  }, 30_000)

  test('a protected list does not tell its options in the error', async () => {
    await visit('/cards')
    const { ref } = (await look(back)).elements[0]!
    const result = await call('act', {
      tabId: back,
      action: { kind: 'select', target: { ref }, value: 'Other' },
    })

    expect(result.ok).toBe(false)
    expect(result.error).toContain('no such option')
    expect(JSON.stringify(result)).not.toContain('saved-secret')
  }, 20_000)

  test('a yes to a button does not pay when it became a payment meanwhile', async () => {
    await visit('/turns')
    const { ref } = (await look(back)).elements.find(({ text }) => text === 'Continue')!

    await call('act', { tabId: back, action: { kind: 'click', target: { ref } } })
    await Bun.sleep(1200)
    await inExtension(`await chrome.scripting.executeScript({ target: { tabId: ${back} },
      func: () => { document.querySelector('button').textContent = 'Next' } })`)
    await setAccess(true, 'ask')
    await inExtension('asked.length = askedIds.length = 0; answer = null')
    const running = call('act', { tabId: back, action: { kind: 'click', target: { ref } } })
    const cards = () => inExtension<string[]>('return askedIds')
    const reply = (callId: string, approved: boolean) =>
      inExtension(
        `port.postMessage({ type: 'approval-reply', callId: '${callId}', approved: ${approved} })`,
      )

    while ((await cards()).length < 1) await Bun.sleep(50)
    await inExtension(`await chrome.scripting.executeScript({ target: { tabId: ${back} },
      func: () => { document.querySelector('button').textContent = 'Pay now' } })`)
    await reply((await cards())[0]!, true)
    while ((await cards()).length < 2) await Bun.sleep(50)
    const [first, second] = await cards()

    expect(second).not.toBe(first)
    await reply(second!, false)
    expect(await running).toMatchObject({ code: 'declined' })
    await inExtension('answer = true')
    await setAccess(true)
    expect((await look(back)).textExcerpt).not.toContain('Charged')
  }, 30_000)

  test('what comes over a button when the pointer arrives does not get the click', async () => {
    await visit('/over')
    await inExtension('asked.length = 0; answer = true')
    const single = await act('Continue')

    expect(single.ok).toBe(false)
    expect(single.error).toContain('covers the target')
    await visit('/over')
    const run = await batch([['Continue', {}]])

    expect(run.steps.map(({ status }) => status)).toEqual(['failed'])
    expect((await look(back)).textExcerpt).not.toContain('Charged')
    await visit('/moves')
    expect(await act('Continue')).toMatchObject({ ok: true })
    expect((await look(back)).textExcerpt).toContain('Clicked')
  }, 30_000)

  for (const path of ['/over', '/framed-over'])
    for (const mode of ['one action', 'a batch'])
      for (const delays of [
        [2, 5, 8, 10, 12],
        [15, 20, 25, 30, 40],
        [60, 80, 120, 160],
      ])
        test(`what comes over a button ${delays.join(', ')} ms later does not get the click: ${path}, ${mode}`, async () => {
          await inExtension('asked.length = 0; answer = true')
          for (const late of delays) {
            await visit('/sent')
            await visit(`${path}#${String(late)}`)
            await (mode === 'a batch' ? batch([['Continue', {}]]) : act('Continue'))
            await Bun.sleep(50)
            expect((await look(back)).textExcerpt).not.toContain('Charged')
          }
          expect(await inExtension<string[]>('return asked')).toHaveLength(0)
        }, 120_000)

  test('a payment whose amount cannot be read is left to the person, whatever the answer', async () => {
    await inExtension('asked.length = 0; answer = true')
    await visit('/no-price')
    expect(await act('Pay now')).toMatchObject({ ok: false, code: 'sensitive_field' })
    expect((await act('Pay now')).error).toContain('by hand')
    await visit('/offer')
    expect(await act('Buy now')).toMatchObject({ ok: false, code: 'sensitive_field' })
    expect((await look(back)).textExcerpt).not.toContain('Charged')
    await visit('/no-price')
    const run = await batch([
      ['Pay now', {}],
      ['Note', { kind: 'fill', text: 'x' }],
    ])

    expect(run.steps).toMatchObject([{ status: 'refused', code: 'sensitive_field' }])
    expect(run.status).toBe('stopped')
    expect(await act('Note', { kind: 'fill', text: 'x' })).toMatchObject({ ok: true })
    for (const key of ['Enter', 'Space']) {
      if (key === 'Space')
        await inExtension(`await chrome.scripting.executeScript({ target: { tabId: ${back} },
          func: () => document.querySelector('button').focus() })`)
      expect(await call('act', { tabId: back, action: { kind: 'press', key } })).toMatchObject({
        code: 'sensitive_field',
      })
    }
    expect((await look(back)).textExcerpt).not.toContain('Charged')
    expect(await inExtension<string[]>('return asked')).toHaveLength(0)
  }, 30_000)

  describe('only a total named as one, with a clear currency, can be paid', () => {
    const cases: [bill: string, total: string | null][] = [
      ['<p>Total: R$ 30,00</p>', 'R$30,00'],
      ['<p>Shipping R$ 5,00</p><div><b>Order total</b><b>US$ 30.00</b></div>', 'US$30.00'],
      ['<dl><dt>Item</dt><dd>€ 9</dd><dt>Total</dt><dd>€ 12</dd></dl>', '€12'],
      [
        '<table><tr><td>Item</td><td>R$ 2,00</td></tr><tr><td>Total</td><td>R$ 7,00</td></tr></table>',
        'R$7,00',
      ],
      ['<p>Item R$ 45,00</p><div><b>Total</b><i>calculating</i></div>', null],
      ['<div><p>Item R$ 45,00</p><p>Total</p></div>', null],
      ['<div><p>Subtotal R$ 45,00</p><p><b>Total</b><i></i></p></div>', null],
      [
        '<div><p>Item R$ 45,00</p><p><b>Total</b><svg width="60" height="20"></svg></p></div>',
        null,
      ],
      ['<div>Total <i style="opacity:0">R$ 45,00</i></div>', null],
      ['<div>Total <b>R$ 10<sup>99</sup></b></div>', null],
      ['<div>Total <i>from</i> <b>R$ 30,00</b></div>', null],
      ['<div>Total <b>R$ 30,00</b><br>+ shipping</div>', null],
      ['<p>Total: R$ 100,00</p><p>Total with shipping: R$ 115,00</p>', null],
      ['<p>R$ 45,00</p><p><b>Total</b> <span>…</span></p>', null],
      ['<p>R$ 45,00</p><p><b>Total</b> <span>...</span></p>', null],
      ['<p>R$ 45,00</p><p><b>Total:</b> <span></span></p>', null],
      ['<p>R$ 45,00</p><p>Total: …</p>', null],
      ['<div><p>R$ 45,00</p><p>Total</p></div><p>R$ 30,00</p>', null],
      ['<p>Total: R$ 100,00</p><p>Total with shipping: calculating</p>', null],
      ['<p>Total: R$ 100,00</p><p><b>Total with shipping</b> <i></i></p>', null],
      ['<p><b>Total</b>: <span>R$ 30,00</span></p>', 'R$30,00'],
      ['<p><b>Total</b><br>R$ 30,00</p>', 'R$30,00'],
      ['<p>Item R$ 30,00</p>', null],
      ['<p>Subtotal: R$ 30,00</p>', null],
      ['<p>Total: 9000</p><p>Shipping R$ 5,00</p>', null],
      ['<p>Total: $ 30.00</p>', null],
      ['<p>Total: 12x R$ 30,00</p>', null],
      ['<p>Total: R$ 30,00</p><p>Total due: R$ 45,00</p>', null],
      ['<p style="opacity:0">Total: R$ 30,00</p><p>Item R$ 45,00</p>', null],
      ['<div>Total<p>R$ 30,00</p><p>R$ 45,00</p></div>', null],
    ]

    for (const [bill, total] of cases)
      test(`${bill}: ${total ?? 'by hand'}`, async () => {
        for (const send of [() => act('Pay now'), () => batch([['Pay now', {}]])]) {
          await inExtension('asked.length = 0; answer = false')
          await visit('/sent')
          await visit(`/bill#${encodeURIComponent(bill)}`)
          await send()
          const asked = await inExtension<string[]>('return asked')

          expect(asked).toHaveLength(total ? 1 : 0)
          if (total) expect(asked[0]).toContain(total)
          expect((await look(back)).textExcerpt).not.toContain('Charged')
        }
        await inExtension('answer = true')
      }, 60_000)
  })

  test('a total that trades places with another price asks again', async () => {
    await visit('/sent')
    await visit(
      `/bill#${encodeURIComponent('<p>Total: <i>R$ 10,00</i></p><p>Other: <i>R$ 70,00</i></p>')}`,
    )
    await inExtension('asked.length = askedIds.length = 0; answer = null')
    const running = act('Pay now')
    const reply = async (index: number, yes: boolean) => {
      while ((await inExtension<string[]>('return askedIds')).length <= index) await Bun.sleep(50)
      await inExtension(
        `port.postMessage({ type: 'approval-reply', callId: askedIds[${index}], approved: ${yes} })`,
      )
    }

    while ((await inExtension<string[]>('return askedIds')).length < 1) await Bun.sleep(50)
    await inExtension(`await chrome.scripting.executeScript({ target: { tabId: ${back} }, func: () => {
      const [a, b] = document.querySelectorAll('i'); [a.textContent, b.textContent] = [b.textContent, a.textContent] } })`)
    await reply(0, true)
    await reply(1, false)
    expect(await running).toMatchObject({ code: 'declined' })
    expect((await inExtension<string[]>('return asked'))[1]).toContain('R$10,00 → R$70,00')
    expect((await look(back)).textExcerpt).not.toContain('Charged')
    await inExtension('answer = true')
  }, 30_000)

  test('a yes to one payment does not cover another with the same amounts', async () => {
    for (const send of [() => act('Pay now'), () => batch([['Pay now', {}]])]) {
      await visit('/sent')
      await visit(`/bill#${encodeURIComponent('<p>Total: R$ 10,00</p>')}`)
      await inExtension('asked.length = askedIds.length = 0; answer = null')
      const running = send()

      for (const [index, yes] of [true, false].entries()) {
        while ((await inExtension<string[]>('return askedIds')).length <= index) await Bun.sleep(50)
        if (index === 0)
          await inExtension(`await chrome.scripting.executeScript({ target: { tabId: ${back} },
            func: () => { document.querySelector('button').textContent = 'Buy now' } })`)
        await inExtension(
          `port.postMessage({ type: 'approval-reply', callId: askedIds[${index}], approved: ${yes} })`,
        )
      }
      await running
      expect((await inExtension<string[]>('return asked'))[1]).toContain('Pay now → Buy now')
      expect((await look(back)).textExcerpt).not.toContain('Charged')
    }
    await inExtension('answer = true')
  }, 30_000)

  test('what is not a payment still works in a part of the page that cannot be read', async () => {
    for (const path of ['/chat', '/blank'])
      for (const yes of [false, true]) {
        await visit('/sent')
        await visit(path)
        await Bun.sleep(300)
        await inExtension(`asked.length = 0; answer = ${yes}`)
        const result = await call('act', {
          tabId: back,
          action: { kind: 'click', target: { x: 100, y: 50 } },
        })

        expect(result.ok).toBe(yes)
        expect(await inExtension<string[]>('return asked')).toHaveLength(1)
        await Bun.sleep(100)
        expect((await look(back)).textExcerpt.includes('Opened')).toBe(yes)
      }
    await inExtension('answer = true')
  }, 30_000)

  test('a check that takes too long is not a yes', async () => {
    await inExtension('asked.length = 0; answer = true')
    for (const moment of ['pointerdown', 'mouseup']) {
      await visit('/sent')
      await visit(`/slow-press#${moment}`)
      await inExtension(
        'asked.length = 0; answer = true; setTimeout(() => { answer = false }, 3000)',
      )
      await act('Pay now')
      expect((await look(back)).textExcerpt).not.toContain('Charged')
    }
    await inExtension('answer = true')
  }, 60_000)

  test('a page that gives way to another while it is pressed does not pay on the new one', async () => {
    for (const mode of ['click', 'Enter', 'Space']) {
      await visit('/jumps')
      await inExtension(`await chrome.scripting.executeScript({ target: { tabId: ${back} },
        func: () => document.querySelector('button').focus() })`)
      await (mode === 'click'
        ? act('Go on')
        : call('act', { tabId: back, action: { kind: 'press', key: mode } }))
      await Bun.sleep(300)
      const { url, textExcerpt } = await look(back)

      expect(url).toContain('/focused')
      expect(textExcerpt).not.toContain('Charged')
    }
  }, 30_000)

  test('a page that changes as the click arrives does not get it, and the person is asked', async () => {
    const sends = [() => act('Pay now'), () => batch([['Pay now', {}]])]

    for (const send of sends) {
      await visit('/sent')
      await visit('/late-price#pointerdown')
      await inExtension('asked.length = askedIds.length = 0; answer = null')
      const running = send()

      for (const [index, yes] of [true, false].entries()) {
        while ((await inExtension<string[]>('return askedIds')).length <= index) await Bun.sleep(50)
        await inExtension(
          `port.postMessage({ type: 'approval-reply', callId: askedIds[${index}], approved: ${yes} })`,
        )
      }
      await running
      expect((await inExtension<string[]>('return asked'))[1]).toContain('R$ 10,00 → R$ 9.000,00')
      expect((await look(back)).textExcerpt).not.toContain('Charged')
    }
    await inExtension('answer = true')
    for (const send of sends) {
      await visit('/sent')
      await visit('/late-price#click')
      await send()
      expect((await look(back)).textExcerpt).not.toContain('Charged')
    }
    await inExtension('asked.length = 0; answer = false')
    for (const send of [() => act('Continue'), () => batch([['Continue', {}]])]) {
      for (const moment of ['pointerdown', 'click']) {
        await visit('/sent')
        await visit(`/late-word#${moment}`)
        await send()
        expect((await look(back)).textExcerpt).not.toContain('Charged')
      }
    }
    expect(await inExtension<string[]>('return asked')).toHaveLength(2)
    await inExtension('answer = true')
  }, 60_000)

  test('a key does not activate what became a payment as it arrived', async () => {
    await inExtension('asked.length = 0; answer = false')
    for (const key of ['Enter', 'Space']) {
      await visit('/sent')
      await visit('/late-word#keydown')
      await inExtension(`await chrome.scripting.executeScript({ target: { tabId: ${back} },
        func: () => document.querySelector('button').focus() })`)
      await call('act', { tabId: back, action: { kind: 'press', key } })
      expect((await look(back)).textExcerpt).not.toContain('Charged')
    }
    expect(await inExtension<string[]>('return asked')).toHaveLength(2)
    await inExtension('answer = true')
  }, 30_000)

  test('a yes covers only the amount that was in sight', async () => {
    const cards = () => inExtension<string[]>('return askedIds')
    const reply = (callId: string, approved: boolean) =>
      inExtension(
        `port.postMessage({ type: 'approval-reply', callId: '${callId}', approved: ${approved} })`,
      )

    const changes = [
      ["document.querySelector('#total').textContent = 'R$ 9.000,00'", 'R$ 10,00 → R$ 9.000,00'],
      ["document.querySelector('#total').textContent = 'R$ 70,00'", 'R$ 10,00 → R$ 70,00'],
      ["document.querySelector('#tip').value = 'R$ 800,00'", 'R$ 1,00 → R$ 800,00'],
      [
        "document.querySelector('#host').shadowRoot.querySelector('p').textContent = 'R$ 600,00'",
        'R$ 3,00 → R$ 600,00',
      ],
    ] as const

    const cases = [
      ...changes.map((change) => ['/price', ...change] as const),
      ['/framed-price', "window.postMessage('go', '*')", 'R$ 10,00 → R$ 9.000,00'] as const,
    ].flatMap((one, index) => [
      { one, yes: index === 0, send: () => act('Pay now') },
      { one, yes: index === 0, send: () => batch([['Pay now', {}]]) },
    ])

    for (const { one, yes, send } of cases) {
      const [path, change, shown] = one

      await visit(path)
      await inExtension('asked.length = askedIds.length = 0; answer = null')
      const running = send()

      while ((await cards()).length < 1) await Bun.sleep(50)
      await inExtension(`await chrome.scripting.executeScript({ target: { tabId: ${back} },
        func: () => { ${change} } })`)
      await reply((await cards())[0]!, true)
      while ((await cards()).length < 2) await Bun.sleep(50)
      expect((await inExtension<string[]>('return asked'))[1]).toContain(shown)
      await reply((await cards())[1]!, yes)
      await running
      expect((await look(back)).textExcerpt.includes('Charged')).toBe(yes)
    }
    await inExtension('answer = true')
  }, 60_000)

  test('each question of a batch has its own card, gone once answered, and Stop stays', async () => {
    await fresh(front)
    await inExtension('asked.length = askedIds.length = settled.length = 0; answer = true')
    const banner = () =>
      inExtension<number>(`
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: ${front} },
          // The cursor alone keeps an empty host: only the banner gives it a height.
          func: () => document.querySelector('[data-mexerica-overlay]')?.getBoundingClientRect().height ?? 0,
        });
        return result;`)
    const running = batch(
      [
        ['Pay now', {}],
        ['Pay now', {}],
        [null, { kind: 'wait', ms: 2500 }],
      ],
      front,
    )

    while ((await inExtension<number>('return settled.length')) < 2) await Bun.sleep(50)
    await Bun.sleep(1200)
    const during = await inExtension<{ askedIds: string[]; settled: string[] }>(
      'return { askedIds, settled }',
    )

    expect(new Set(during.askedIds).size).toBe(2)
    expect(during.settled).toEqual(during.askedIds)
    expect(await banner()).toBeGreaterThan(20)
    expect((await running).status).toBe('done')
    expect(await banner()).toBe(0)
  }, 20_000)

  /** The first step showed on the page and the wait after it began. */
  const underway = async (tabId = back) => {
    for (;;) {
      const text = await inExtension<string>(`
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: ${tabId} }, func: () => document.querySelector('#out')?.textContent ?? '' });
        return result;`)

      if (text === 'Late') break
      await Bun.sleep(50)
    }
    await Bun.sleep(300)
  }

  test('a stop reaches a batch between its steps', async () => {
    await fresh()
    const running = batch([
      ['Slow', {}],
      [null, { kind: 'wait', ms: 10_000 }],
      ['Save', {}],
    ])

    await underway()
    const askedAt = Date.now()

    await inExtension(`port.postMessage({ type: 'stop-session' })`)
    const stopped = await running

    expect(Date.now() - askedAt).toBeLessThan(1000)

    expect(stopped).toMatchObject({ status: 'stopped', reason: 'person' })
    expect(stopped.page).toBeUndefined()
    expect(await attachedTabs()).not.toContain(back)
    expect((await look(back)).textExcerpt).not.toContain('Saved')
  }, 20_000)

  for (const end of ['cancel', 'switch'] as const) {
    test(`a running batch lets go of its tab after ${end}`, async () => {
      await setAccess(true)
      await fresh()
      const { elements } = await look(back)
      const actions = [
        {
          kind: 'click',
          target: { ref: elements.find(({ text }) => text.startsWith('Slow'))!.ref },
        },
        { kind: 'wait', ms: 10_000 },
      ]

      await inExtension(`
        port.postMessage({type:'execute-call',call:{callId:'ended-${end}',sessionId:'fixture',
          agentName:'Bot',op:'act_batch',params:${JSON.stringify({ tabId: back, actions })}}});`)
      await underway()
      expect(await attachedTabs()).toContain(back)
      await inExtension(
        end === 'cancel'
          ? "port.postMessage({type:'cancel-call',callId:'ended-cancel'})"
          : "port.postMessage({type:'panel-prefs',sessionKey:'another',driverMode:'auto',backgroundMode:'tab-group'})",
      )
      const until = Date.now() + 3000

      while ((await attachedTabs()).includes(back) && Date.now() < until) await Bun.sleep(20)
      expect(await attachedTabs()).not.toContain(back)
      await inExtension(
        "port.postMessage({type:'panel-prefs',sessionKey:'s',driverMode:'auto',backgroundMode:'tab-group'})",
      )
    }, 20_000)
  }

  test('a late or unknown cancel keeps the tab of a conversation at work', async () => {
    await setAccess(true)
    await fresh()
    const finished = `port.postMessage({type:'cancel-call',callId:'finished'})`

    await inExtension(`
      return new Promise(resolve => {
        port.onMessage.addListener(m => {if (m.type === 'call-result' && m.callId === 'finished') resolve()});
        port.postMessage({type:'execute-call',call:{callId:'finished',sessionId:'fixture',
          agentName:'Bot',op:'devtools',params:{tabId:${back}}}});
      });`)
    expect(await attachedTabs()).toContain(back)
    // Its cancel arrives after its answer.
    await inExtension(finished)
    await Bun.sleep(300)
    expect(await attachedTabs()).toContain(back)

    const running = batch([
      ['Slow', {}],
      [null, { kind: 'wait', ms: 1500 }],
      ['Save', {}],
    ])

    await underway()
    await inExtension(`port.postMessage({type:'cancel-call',callId:'never-received'})`)
    expect(await running).toMatchObject({ status: 'done' })
  }, 20_000)

  test('stopping a running batch keeps a shared debugger for the other conversation', async () => {
    await setAccess(true)
    const shared = await inExtension<number>(
      `return (await chrome.tabs.create({url:${JSON.stringify(server.url)}, active:false})).id`,
    )

    try {
      await fresh(shared)
      const ready = await inExtension<boolean>(`
        globalThis.sharedPanel = chrome.runtime.connect({name:'mexerica-panel'});
        sharedPanel.postMessage({type:'panel-init',tabId:${front},sessionKey:'sharing',
          sessionTitle:'Fixture',driverMode:'auto',backgroundMode:'tab-group'});
        return new Promise(resolve => {
          const callId = crypto.randomUUID();
          sharedPanel.onMessage.addListener(m => {if (m.type === 'call-result' && m.callId === callId) resolve(m.result.ok);});
          sharedPanel.postMessage({type:'execute-call',call:{callId,sessionId:'fixture',agentName:'Fixture',
            op:'devtools',params:{tabId:${shared}}}});
        });`)

      expect(ready).toBe(true)
      const running = batch(
        [
          ['Slow', {}],
          [null, { kind: 'wait', ms: 10_000 }],
          ['Save', {}],
        ],
        shared,
      )

      await underway(shared)
      await inExtension("port.postMessage({type:'stop-session'})")
      expect(await running).toMatchObject({ status: 'stopped', reason: 'person' })
      expect(await attachedTabs()).toContain(shared)
      expect(await activeTab()).toBe(front)
    } finally {
      await inExtension(
        `globalThis.sharedPanel?.disconnect(); await chrome.tabs.remove(${shared});`,
      )
    }
  }, 20_000)

  test('a stop reaches a batch after the conversation in the panel changed', async () => {
    await fresh()
    const running = batch([
      ['Slow', {}],
      [null, { kind: 'wait', ms: 5000 }],
      ['Save', {}],
    ])

    await underway()
    await inExtension(`
      const prefs = { type: 'panel-prefs', driverMode: 'auto', backgroundMode: 'tab-group' };
      port.postMessage({ ...prefs, sessionKey: 'another' });
      port.postMessage({ type: 'stop-session' });
      port.postMessage({ ...prefs, sessionKey: 's' });`)
    expect(await running).toMatchObject({ status: 'stopped', reason: 'person' })
    expect((await look(back)).textExcerpt).not.toContain('Saved')
  }, 20_000)

  for (const op of ['look', 'capture', 'handoff'] as const) {
    test(`a stop reaches a ${op} still waiting for its tab`, async () => {
      await setAccess(true)
      await fresh()
      const running = batch([
        [null, { kind: 'wait', ms: 3000 }],
        [null, { kind: 'wait', ms: 3000 }],
      ])

      await Bun.sleep(300)
      const waiting = call(op, { tabId: back })

      await Bun.sleep(200)
      await inExtension(`port.postMessage({ type: 'stop-session' })`)
      expect(await running).toMatchObject({ status: 'stopped', reason: 'person' })
      expect(await Promise.race([waiting, Bun.sleep(3000)])).toEqual({
        ok: false,
        error: 'Stopped by the person.',
      })
    }, 20_000)
  }

  test('a double click on one card of the page does not approve the next one', async () => {
    await fresh(front)
    await setAccess(true, 'ask')
    await inExtension('asked.length = 0; answer = null')
    const { targetInfos } = await send<{ targetInfos: { targetId: string; url: string }[] }>(
      'Target.getTargets',
    )
    const url = await inExtension<string>(`return (await chrome.tabs.get(${front})).url`)
    const { targetId } = targetInfos.find((target) => target.url === url)!
    const { sessionId } = await send<{ sessionId: string }>('Target.attachToTarget', {
      targetId,
      flatten: true,
    })
    const press = async () => {
      const { x, y } = await inExtension<{ x: number; y: number }>(`
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: ${front} },
          func: () => {
            const { right, bottom } = document.querySelector('[data-mexerica-overlay]').getBoundingClientRect();
            return { x: right - 40, y: bottom - 26 };
          },
        });
        return result;`)

      for (const type of ['mousePressed', 'mouseReleased'])
        await send(
          'Input.dispatchMouseEvent',
          { type, x, y, button: 'left', clickCount: 1 },
          sessionId,
        )
    }
    const cards = async (count: number) => {
      while ((await inExtension<number>('return asked.length')) < count) await Bun.sleep(10)
    }
    const title = () => inExtension<string>(`return (await chrome.tabs.get(${front})).title`)
    const cardHeight = () =>
      inExtension<number>(`
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: ${front} },
          func: () => document.querySelector('[data-mexerica-overlay]')?.getBoundingClientRect().height ?? 0,
        });
        return result;`)

    try {
      const running = batch(
        [
          ['Save', {}],
          ['Pay now', {}],
        ],
        front,
      )

      await cards(1)
      await Bun.sleep(700)
      await press()
      await cards(2)
      while ((await cardHeight()) < 80) await Bun.sleep(10)
      await press()
      // Long enough for a payment that did go through to show.
      await Bun.sleep(2000)
      expect(await title()).toBe('Page')
      await press()
      expect((await running).status).toBe('done')
      expect(await title()).toBe('paid')
    } finally {
      await send('Target.detachFromTarget', { sessionId })
      await inExtension('answer = true')
      await setAccess(true)
    }
  }, 20_000)

  test('nor does a double click on one card of the side panel', async () => {
    const approved = await inExtension<string[][]>(`
      const { renderMessagesList } = await import('/panel/chat-view.js');
      const container = document.createElement('div');
      const done = [];
      const seen = [];
      const show = (...ids) => renderMessagesList({
        container, messages: [], streamingText: '', tools: [], handoffs: [],
        approvals: ids.map((callId) => ({ callId, kind: 'browser', title: callId, detail: callId })),
        onApprove: (card) => { done.push(card.callId); show('second'); },
      });
      const press = () => {
        container.querySelector('.action-card-btns .mx-btn-primary').click();
        seen.push([...done]);
      };
      const later = () => new Promise((r) => setTimeout(r, 600));
      show('first', 'second');
      await later();
      press();
      press();
      show('second');
      await later();
      press();
      return seen;`)

    expect(approved).toEqual([['first'], ['first'], ['first', 'second']])
  })

  test('a page confirmation never holds the work', async () => {
    await fresh()
    expect(changesOf(await act('Delete'))).toEqual({
      dialogs: [{ type: 'confirm', message: 'Delete it?', answer: 'dismiss' }],
    })
    expect(changesOf(await act('Delete', { dialog: 'accept' }))).toEqual({
      appeared: ['Deleted'],
      dialogs: [{ type: 'confirm', message: 'Delete it?', answer: 'accept' }],
    })
  }, 20_000)

  test('a covered button is reported instead of clicking what is on top', async () => {
    await fresh()
    const result = await act('Below')

    expect(result.ok).toBe(false)
    expect(result.error).toContain('Cookie notice')
  }, 20_000)

  test('a download comes back with its file', async () => {
    await fresh()
    const [file] = changesOf(await act('Report'))?.downloads ?? []

    expect(file).toMatchObject({ name: 'report.csv', state: 'completed' })
    expect(readFileSync(file!.path!, 'utf8')).toBe('a,b\n1,2\n')
    expect((await call('list_downloads')).data).toMatchObject({ downloads: [{ path: file!.path }] })
  }, 20_000)

  test('a tab opened by a step can be used next', async () => {
    await fresh()
    const [opened] = changesOf(await act('Popup'))?.openedTabs ?? []

    expect(opened).toBeDefined()
    expect(await activeTab()).toBe(front)
    await setAccess(false)
    expect((await look(opened!.tabId)).url).toContain('/popup')
    await call('close_tab', { tabId: opened!.tabId })
    await setAccess(true)
  }, 20_000)

  test('payments and passwords wait for the person even after the yes', async () => {
    await fresh()
    await inExtension('asked.length = 0; answer = false')
    expect(await act('Pay now')).toMatchObject({ ok: false, code: 'declined' })
    expect(await act('Enter account')).toMatchObject({ ok: false, code: 'declined' })
    expect(await act('[SENSITIVE FIELD]', { kind: 'fill', text: 'x' })).toMatchObject({
      code: 'sensitive_field',
    })
    expect(await inExtension<string[]>('return asked')).toHaveLength(2)
    await inExtension('answer = true')
    expect(changesOf(await act('Pay now'))?.title?.to).toBe('paid')
  }, 20_000)

  test('a saved password never comes back to the Bot', async () => {
    await inExtension('answer = true')
    for (const kind of ['click', 'right_click', 'double_click'] as const) {
      await visit('/login')
      const result = await act('[SENSITIVE FIELD]', { kind })

      expect(result.ok).toBe(true)
      expect(JSON.stringify(result)).not.toContain('saved-secret')
    }
    await visit('/shown')
    const typed = await act('[SENSITIVE FIELD] Digite', { kind: 'type', text: 'x' })

    expect(typed).toMatchObject({ code: 'sensitive_field' })
    expect(JSON.stringify(typed)).not.toContain('saved-secret')
  }, 30_000)

  test('passwords, cards and codes in Portuguese are left to the person, and common fields are not', async () => {
    await visit('/by-hand')
    const names = (await look(back)).elements.map(({ text }) => text)

    expect(names).toEqual([
      '[SENSITIVE FIELD] Digite',
      '[SENSITIVE FIELD] Numero',
      '[SENSITIVE FIELD] Validade (MM/AA)',
      '[SENSITIVE FIELD] Tres digitos',
      'Senha de acesso',
      'Código postal',
      'Código do produto',
      'Cupom',
      'Continuar',
      '[SENSITIVE FIELD] Código',
      'Código',
      'Validade do lote',
    ])
    await inExtension('asked.length = 0; answer = false')
    for (const name of names.filter((text) => text.startsWith('[SENSITIVE'))) {
      expect(await act(name, { kind: 'fill', text: '1' })).toMatchObject({
        code: 'sensitive_field',
      })
    }
    expect(await inExtension<number>('return asked.length')).toBe(0)
    for (const name of ['Código postal', 'Código do produto', 'Cupom', 'Validade do lote']) {
      expect(changesOf(await act(name, { kind: 'fill', text: '12' }))).toEqual({ field: '12' })
    }
    expect(await inExtension<number>('return asked.length')).toBe(0)
    expect(await act('Senha de acesso', { kind: 'fill', text: '1' })).toMatchObject({
      code: 'declined',
    })
    await inExtension('answer = true')
    const typed = await act('Senha de acesso', { kind: 'type', text: '1' })

    expect(typed.ok).toBe(true)
    expect(JSON.stringify(typed)).not.toContain('saved-secret')
    await inExtension('answer = false')
    expect(await act('Continuar')).toMatchObject({ code: 'sensitive_field' })
    await inExtension('answer = true')
  }, 30_000)

  test('a login without a form also waits for the person', async () => {
    await visit('/loose')
    await inExtension('answer = false')
    expect(await act('[SENSITIVE FIELD]', { kind: 'right_click' })).toMatchObject({
      code: 'declined',
    })
    expect(await act('Enter')).toMatchObject({ code: 'declined' })
    expect(await act('Show')).toMatchObject({ code: 'declined' })
    expect(await act('Help')).toMatchObject({ ok: true })
    expect(await act('User', { kind: 'fill', text: 'ana' })).toMatchObject({ ok: true })
  }, 20_000)

  test('payments inside frames, components and by Enter wait for the person', async () => {
    await inExtension('answer = false')
    for (const [path, code] of [
      ['/frame', 'declined'],
      ['/sandboxed', 'sensitive_field'],
      ['/shadow', 'declined'],
      ['/closed', 'sensitive_field'],
      ['/blank-total', 'sensitive_field'],
    ] as const) {
      await visit(path)
      expect(
        await call('act', { tabId: back, action: { kind: 'click', target: { x: 100, y: 50 } } }),
      ).toMatchObject({ code })
    }
    await visit('/component')
    const [component] = (await look(back)).elements

    expect(
      await call('act', {
        tabId: back,
        action: { kind: 'click', target: { ref: component!.ref } },
      }),
    ).toMatchObject({ code: 'declined' })
    await visit('/coupon')
    expect(await act('Coupon', { kind: 'fill', text: 'x' })).toMatchObject({ ok: true })
    expect(
      await call('act', { tabId: back, action: { kind: 'press', key: 'Enter' } }),
    ).toMatchObject({ code: 'declined' })
    await inExtension('answer = true')
  }, 30_000)

  test('a page with a frame or a pending request does not slow the next steps', async () => {
    for (const path of ['/sandboxed', '/hang']) {
      await visit(path)
      const started = Date.now()

      expect(await visit('/sent')).toMatchObject({ ok: true })
      expect(Date.now() - started).toBeLessThan(4000)
    }
  }, 30_000)

  test('switching tabs brings the chosen one to the front', async () => {
    await call('focus_tab', { tabId: back })
    expect(await activeTab()).toBe(back)
    await call('focus_tab', { tabId: front })
    expect(await activeTab()).toBe(front)
  })

  test('taking the yes back during a step keeps the page from the Bot', async () => {
    await visit('/busy')
    const { ref } = (await look(back)).elements.find((element) => element.text === 'Go')!
    const running = call('act', {
      tabId: back,
      settle: true,
      action: { kind: 'click', target: { ref } },
    })

    await Bun.sleep(1200)
    await setAccess(false)
    let ended = false

    void running.finally(() => (ended = true))
    while (!ended) expect(await attachedTabs()).not.toContain(back)
    const result = await running

    expect(result).toMatchObject({ ok: false, code: 'no_tab' })
    expect(JSON.stringify(result)).not.toContain('private-text')
    expect(await attachedTabs()).not.toContain(back)
    await setAccess(true)
    await fresh()
    expect(changesOf(await act('Delete'))?.dialogs).toHaveLength(1)
  }, 20_000)

  const panelTabs = () =>
    inExtension<ManagedTabInfo[]>(`
      return new Promise((done) => {
        const receive = (m) => {
          if (m.type !== 'session-tabs') return;
          port.onMessage.removeListener(receive);
          done(m.tabs);
        };
        port.onMessage.addListener(receive);
        port.postMessage({ type: 'list-session-tabs' });
      });`)

  const controlTab = (type: 'take-tab' | 'return-tab', tabId: number, scope = 's') =>
    inExtension<boolean>(`
      return new Promise((done) => {
        const requestId = crypto.randomUUID();
        const receive = (m) => {
          if (m.type !== 'tab-control-result' || m.requestId !== requestId) return;
          port.onMessage.removeListener(receive);
          done(m.ok);
        };
        port.onMessage.addListener(receive);
        port.postMessage({ type: '${type}', requestId, tabId: ${tabId}, sessionKey: '${scope}' });
      });`)

  test('the panel lists and releases the fifth tab without touching its neighbors', async () => {
    await setAccess(true)
    const ids: number[] = []

    for (let i = 0; i < 5; i++) {
      const opened = await call('open_background', { url: `${server.url}controlled?id=${i}` })

      expect(opened.ok).toBe(true)
      ids.push((opened.data as { tabId: number }).tabId)
    }
    const last = ids[4]!
    const neighbor = ids[3]!
    const tabs = await panelTabs()

    expect(tabs.filter((tab) => ids.includes(tab.tabId)).map((tab) => tab.tabId)).toEqual(ids)
    expect(
      await inExtension<number>(`
        const { renderBrowserTabs } = await import(chrome.runtime.getURL('panel/browser-tabs.js'));
        const bar = document.createElement('section');
        document.body.append(bar);
        renderBrowserTabs(bar, {
          tabs: ${JSON.stringify(tabs)}, pending: new Set(), open: true, error: '',
          onControl: () => {}, onFocus: () => {}, onToggle: () => {}, onCloseAll: () => {},
        });
        const count = bar.querySelectorAll('[data-tab-control]').length;
        bar.remove();
        return count;`),
    ).toBe(tabs.length)
    expect(await call('look', { tabId: last })).toMatchObject({ ok: true })
    expect(await controlTab('take-tab', last)).toBe(true)
    expect(await panelTabs()).toContainEqual(
      expect.objectContaining({ tabId: last, control: 'person' }),
    )
    expect(await attachedTabs()).not.toContain(last)
    expect(await call('look', { tabId: neighbor })).toMatchObject({ ok: true })
    for (const op of [
      'look',
      'capture',
      'devtools',
      'act',
      'act_batch',
      'handoff',
      'focus_tab',
      'close_tab',
    ] as const) {
      expect(await call(op, { tabId: last })).toMatchObject({ ok: false, code: 'no_tab' })
    }
    const list = await call('list_tabs')

    expect((list.data as { tabs: ManagedTabInfo[] }).tabs.map((tab) => tab.tabId)).not.toContain(
      last,
    )

    // An untrusted conversation cannot return an individually held tab, even with broad Chrome access.
    await inExtension(`
      port.postMessage({ type: 'panel-prefs', sessionKey: 'new-scope', driverMode: 'auto', backgroundMode: 'tab-group' });`)
    expect(await controlTab('return-tab', last, 'new-scope')).toBe(false)
    expect(await call('look', { tabId: last })).toMatchObject({ ok: false, code: 'no_tab' })
    await inExtension(`
      port.postMessage({ type: 'panel-prefs', sessionKey: 's', driverMode: 'auto', backgroundMode: 'tab-group' });
      port.postMessage({ type: 'close-session-tabs' });`)
    expect(await inExtension(`return (await chrome.tabs.get(${last})).id;`)).toBe(last)
    expect(await controlTab('return-tab', last)).toBe(true)
    expect(await call('look', { tabId: last })).toMatchObject({ ok: true })
    await inExtension(`await chrome.tabs.remove(${last});`)
  }, 30_000)

  test('taking one tab cuts a pending step and queued read on that tab', async () => {
    await setAccess(true, 'ask')
    await inExtension('asked.length = 0; answer = null')
    const running = call('act', {
      tabId: back,
      action: { kind: 'navigate', url: `${server.url}sent` },
    })

    while ((await inExtension<number>('return asked.length;')) === 0) await Bun.sleep(50)
    const queued = call('look', { tabId: back })
    const urlBefore = await inExtension<string>(`return (await chrome.tabs.get(${back})).url;`)

    expect(await controlTab('take-tab', back)).toBe(true)
    expect(await running).toMatchObject({ ok: false, code: 'no_tab' })
    expect(await queued).toMatchObject({ ok: false, code: 'no_tab' })
    expect(await inExtension(`return (await chrome.tabs.get(${back})).url;`)).toBe(urlBefore)
    expect(await attachedTabs()).not.toContain(back)
    expect(await call('look', { tabId: front })).toMatchObject({ ok: true })
    expect(await controlTab('return-tab', back)).toBe(true)
    await inExtension('answer = true')
    await setAccess(true)
  }, 20_000)

  test('individual control is persisted for a new connection', async () => {
    await setAccess(true)
    expect(await call('look', { tabId: front })).toMatchObject({ ok: true })
    expect(await controlTab('take-tab', front)).toBe(true)
    const state = await inExtension(
      `return (await chrome.storage.session.get('mexerica.personTabs'))['mexerica.personTabs'][${front}];`,
    )

    expect(state).toEqual({ sessionKey: 's', confirmed: true })
    const nextPanel = await inExtension<{
      availablePrimary: number | null
      tabs: ManagedTabInfo[]
    }>(`
      return new Promise((done) => {
        const next = chrome.runtime.connect({ name: 'mexerica-panel' });
        next.onMessage.addListener((m) => {
          if (m.type !== 'session-tabs') return;
          next.disconnect();
          done(m);
        });
        next.postMessage({ type: 'panel-init', tabId: ${front}, sessionKey: 's', sessionTitle: 'Test', driverMode: 'auto', backgroundMode: 'tab-group' });
      });`)

    expect(nextPanel.availablePrimary).toBeNull()
    expect(nextPanel.tabs).toContainEqual(
      expect.objectContaining({ tabId: front, control: 'person' }),
    )
    expect(await call('look')).toMatchObject({ ok: false, code: 'no_tab' })
    expect(await controlTab('return-tab', front)).toBe(true)
    expect(await call('look')).toMatchObject({ ok: true })
  }, 20_000)

  test('a tab the Agent never touched is listed and can be taken before it gets there', async () => {
    await setAccess(true)
    const untouched = await inExtension<number>(
      `return (await chrome.tabs.create({ url: '${server.url}untouched', active: false })).id`,
    )
    const { targetInfos } = await send<{ targetInfos: { targetId: string; url: string }[] }>(
      'Target.getTargets',
    )
    const target = targetInfos.find(({ url }) => url.endsWith('/untouched'))
    // As the developer tools of the person do.
    const tools = await send<{ sessionId: string }>('Target.attachToTarget', {
      targetId: target?.targetId,
      flatten: true,
    })

    expect(await panelTabs()).toContainEqual(expect.objectContaining({ tabId: untouched }))
    expect(await controlTab('take-tab', untouched)).toBe(true)
    expect(await call('look', { tabId: untouched })).toMatchObject({ ok: false, code: 'no_tab' })
    await send('Target.detachFromTarget', { sessionId: tools.sessionId })
    await setAccess(false)
    expect(await panelTabs()).toContainEqual(
      expect.objectContaining({ tabId: untouched, control: 'person' }),
    )
    await setAccess(true)
    expect(await controlTab('return-tab', untouched)).toBe(true)
    expect(await call('look', { tabId: untouched })).toMatchObject({ ok: true })
    await inExtension(`await chrome.tabs.remove(${untouched});`)
  }, 20_000)

  test('a page that hangs does not keep the person from taking it', async () => {
    await setAccess(true)
    const opened = await call('open_background', { url: `${server.url}stuck` })
    const { tabId } = opened.data as { tabId: number }

    expect(await call('look', { tabId })).toMatchObject({ ok: true })
    const running = act('Freeze', {}, tabId)

    await Bun.sleep(2500)
    expect(await controlTab('take-tab', tabId)).toBe(true)
    expect(await running).toMatchObject({ ok: false, code: 'no_tab' })
    expect(await attachedTabs()).not.toContain(tabId)
    await inExtension(`await chrome.tabs.remove(${tabId});`)
  }, 40_000)

  test('taking the yes back stops the reach at once', async () => {
    await setAccess(false)
    expect(await call('look', { tabId: back })).toMatchObject({ ok: false, code: 'no_tab' })

    expect(await attachedTabs()).not.toContain(back)
  })

  function registerRestartCases() {
    const ends = [
      'stop-session',
      'stop-all',
      'revoke',
      'switch',
      'close-panel',
      'cancel-call',
    ] as const

    for (const finish of ends) {
      test(`${finish} after a worker restart releases only the intended debugger sessions`, async () => {
        const borrowedUrl = `${server.url}?borrowed=${finish}`
        const [borrowed, other] = await inExtension<[number, number]>(`
        await chrome.storage.local.set({'mexerica.settings':{browserAccess:true,language:'en'}});
        const tab = async url => {
          const {id} = await chrome.tabs.create({url, active:false});
          // A tab still loading has no address yet, and a call for it is refused.
          while ((await chrome.tabs.get(id)).status !== 'complete') await new Promise(r => setTimeout(r, 20));
          return id;
        };
        return [await tab(${JSON.stringify(borrowedUrl)}), await tab(${JSON.stringify(`${server.url}?other=${finish}`)})];`)
        const extension = await inExtension<string>('return chrome.runtime.id')
        const targets = async () =>
          (
            await send<{ targetInfos: { targetId: string; type: string; url: string }[] }>(
              'Target.getTargets',
            )
          ).targetInfos
        const worker = async () =>
          (await targets()).find(
            ({ type, url }) =>
              type === 'service_worker' && url.startsWith(`chrome-extension://${extension}/`),
          )
        const bind = (name: 'cleanupPanel' | 'otherPanel', tabId: number, sessionKey: string) =>
          inExtension(`
          globalThis[${JSON.stringify(name)}] = chrome.runtime.connect({name:'mexerica-panel'});
          ${name}.postMessage({type:'panel-init',tabId:${tabId},sessionKey:${JSON.stringify(sessionKey)},
            sessionTitle:'Fixture',driverMode:'auto',backgroundMode:'tab-group'});`)
        const read = (name: 'cleanupPanel' | 'otherPanel', tabId: number) =>
          inExtension<boolean>(`
          return new Promise(resolve => {
            const callId = crypto.randomUUID();
            ${name}.onMessage.addListener(m => {if (m.type === 'call-result' && m.callId === callId) resolve(m.result.ok);});
            ${name}.postMessage({type:'execute-call',call:{callId,sessionId:'fixture',agentName:'Fixture',op:'devtools',params:{tabId:${tabId}}}});
          });`)
        const owns = (tabId: number) =>
          inExtension<boolean>(`
          return (await chrome.debugger.sendCommand({tabId:${tabId}}, 'Runtime.evaluate', {
            expression:'true',returnByValue:true,
          }).catch(() => null))?.result?.value === true;`)
        const ownScope = `cleanup-${finish}`
        const otherScope = `other-${finish}`
        let outside: string | undefined

        try {
          await bind('cleanupPanel', front, ownScope)
          await bind('otherPanel', other, otherScope)
          expect(await read('cleanupPanel', borrowed)).toBe(true)
          expect(await read('otherPanel', other)).toBe(true)
          const target = (await targets()).find(({ url }) => url === borrowedUrl)
          const old = await worker()

          expect(Boolean(target && old)).toBe(true)
          outside = (
            await send<{ sessionId: string }>('Target.attachToTarget', {
              targetId: target!.targetId,
              flatten: true,
            })
          ).sessionId
          expect(await owns(borrowed)).toBe(true)
          expect(await owns(other)).toBe(true)
          await send('Target.closeTarget', { targetId: old!.targetId })
          const untilRestart = Date.now() + 3000

          while ((await worker())?.targetId === old!.targetId && Date.now() < untilRestart) {
            await Bun.sleep(20)
          }
          expect((await worker())?.targetId === old!.targetId).toBe(false)
          await bind('cleanupPanel', front, ownScope)
          if (finish === 'revoke') {
            await inExtension(
              "await chrome.storage.local.set({'mexerica.settings':{browserAccess:false,language:'en'}})",
            )
          } else if (finish === 'switch') {
            await inExtension(
              "cleanupPanel.postMessage({type:'panel-prefs',sessionKey:'new-scope',driverMode:'auto',backgroundMode:'tab-group'})",
            )
          } else if (finish === 'close-panel') {
            await inExtension('cleanupPanel.disconnect()')
          } else if (finish === 'cancel-call') {
            // Stop on the Desktop only names the call, which the new worker never received.
            await inExtension(
              "cleanupPanel.postMessage({type:'cancel-call',callId:'from-before-the-restart'})",
            )
          } else {
            await inExtension(`cleanupPanel.postMessage({type:${JSON.stringify(finish)}})`)
          }
          const untilStop = Date.now() + 3000
          const otherStays = finish !== 'stop-all' && finish !== 'revoke'

          while (
            Date.now() < untilStop &&
            ((await owns(borrowed)) || (!otherStays && (await owns(other))))
          ) {
            await Bun.sleep(20)
          }
          expect(await owns(borrowed)).toBe(false)
          expect(await owns(other)).toBe(otherStays)
          const external = await send<{ result: { value: boolean } }>(
            'Runtime.evaluate',
            { expression: 'true', returnByValue: true },
            outside,
          )

          expect(external.result.value).toBe(true)
          expect(await activeTab()).toBe(front)
        } finally {
          if (outside) await send('Target.detachFromTarget', { sessionId: outside }).catch(() => {})
          await inExtension(`await chrome.tabs.remove([${borrowed}, ${other}]);`)
        }
      }, 20_000)
    }
  }
}

describe.skipIf(!chromePath)('the extension working in this Chrome', () =>
  registerChromeTests(false),
)
describe.skipIf(!chromePath)('the extension after a worker restart', () =>
  registerChromeTests(true),
)
