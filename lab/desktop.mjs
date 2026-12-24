import {app,BrowserWindow,ipcMain,nativeTheme,session} from 'electron'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {exercises} from './exercises.mjs'
import {registerAppScheme,registerAppProtocolHandler} from 'desk:electron/main/app-protocol.ts'
import {startSkyberga} from 'desk:electron/main/mexerica/skyberga/bootstrap.ts'
import {InputGuard} from 'desk:electron/main/mexerica/skyberga/input-guard.ts'
import {withSkyberga} from 'desk:electron/main/mexerica/skyberga/entry.ts'
import {setActiveLocale} from 'desk:electron/main/i18n.ts'
import {macScreenApp, computerGate} from 'desk:electron/main/local-runtime/mac-screen-app.ts'
import {screenHost} from 'desk:electron/main/local-runtime/mac-screen.ts'
import {readDesktopMacPermissions} from 'desk:electron/main/mac-permissions.ts'
import {browsersAllowedHere} from 'desk:electron/mexerica/cua-policy.ts'
import {skybergaModules} from 'server:mexerica/skyberga/wiring.ts'

const root = dirname(fileURLToPath(import.meta.url))
const out = process.env.LAB_OUT
if (!out || !process.env.LAB_DATA || !process.env.LAB_ROOT) throw Error('test directory required')
const mac = process.platform === 'darwin'
const lang = process.env.LAB_LANG || 'pt-BR'
const theme = process.env.LAB_THEME || 'dark'
mkdirSync(out,{recursive:true})
app.setPath('userData',process.env.LAB_DATA)
app.commandLine.appendSwitch('lang',lang)
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
registerAppScheme()
app.on('window-all-closed',()=>{})
const log = (...parts) => console.log('app',Math.round(performance.now()),...parts)
const register = ipcMain.handle.bind(ipcMain)
let proofStart=0
let lastReply=0
let checks=0
const audit=[]
const draws=[]
let stopped=0
let dropReply=false
const signals=[]
let bounds
let lastProbe
let frameId
let test=0
const {setHud,hudAt,blockingReason}=InputGuard.prototype
InputGuard.prototype.setHud=function(scope){
  bounds=scope?.bounds
  log('layout', test, bounds?.width, bounds?.height)
  return setHud.call(this,scope)
}
InputGuard.prototype.hudAt=function(x,y){
  const probe={test,x:Math.round(x),y:Math.round(y),height:bounds?.height,at:Math.round(performance.now())}
  lastProbe=probe
  const check=hudAt.call(this,x,y)
  void check.then(ok=>{
    probe.ok=ok
    if(!ok||draws.at(-1)?.frames===1) log('frame observation',JSON.stringify(probe))
  })
  return check
}
InputGuard.prototype.blockingReason=function(){
  const result=blockingReason.call(this)
  if (result) log('state at check',test,result)
  return result
}
ipcMain.handle = (name,fn)=>register(name,(event,...args)=>{
  const action=args[0]?.type
  if(action==='stop') stopped=Math.round(performance.now())
  if(action==='holdShown'){
    if(frameId!==args[0].id){
      test++
      frameId=args[0].id
      lastProbe=null
      log('first view',test,hud.getContentBounds().height,Math.round(args[0].y),hud.isVisible(),hud.webContents.isLoadingMainFrame())
    }
    const now=performance.now()
    const ms=Math.round(now-(lastReply||now))
    if(!proofStart)proofStart=now
    lastReply=now;checks++
    audit.push(['paint',Math.round(now),ms])
    if(!mac||ms>410)log('paint',checks,ms,Math.round(now-proofStart))
    if (mac) {
      if (draws.at(-1)?.id!==args[0].id)draws.push({id:args[0].id,first:Math.round(now),last:Math.round(now),gap:0,frames:0,seconds:new Set()})
      const draw=draws.at(-1)
      draw.gap=Math.max(draw.gap,Math.round(now)-draw.last)
      draw.last=Math.round(now)
      draw.frames++
      void js(hud,"document.querySelector('[data-bar-time]')?.textContent.match(/[123]/)?.[0]").then(second=>{
        if(!second||draw.seconds.has(second))return
        log('visible',draws.length,second)
        draw.seconds.add(second)
        if(second==='3')void shot(hud,'count-'+draws.length).catch(()=>{})
      }).catch(()=>{})
    }
  }
  const received=Math.round(performance.now())
  const value=fn(event,...args)
  if(action==='holdShown'&&draws.at(-1)?.frames===1){
    const serial=test
    void Promise.resolve(value).then(()=>log('handled first view',serial,JSON.stringify(lastProbe),hud?.isDestroyed()?0:hud.getContentBounds().height)).catch(()=>{})
  }
  if (['holdHidden','holdCancel','pause','resume','stop'].includes(action)) {
    const signal={action,received}
    signals.push(signal)
    void Promise.resolve(value).then(()=>{signal.completed=Math.round(performance.now())}).catch(()=>{})
    log('from UI',action)
  }
  return value
})
const trim = (v) => String(v).replace(/(https?|file):[\S]+/g,'[url]').replace(/\/(?:Users|home)\/[^/]+/g,'[home]').slice(0,215)
process.on('uncaughtException',e=>{log('exception',trim(e.message));app.exit(1)})
process.on('unhandledRejection',e=>{log('rejected',trim(e.message));app.exit(1)})
const owner = {userId:'person', deviceId:'desk',conversationId:'chat'}
const wire = data=>JSON.parse(JSON.stringify(data))
const handle = withSkyberga(undefined)
globalThis.sendToTestDesktop = async (device,packet,{timeoutMs}) => {
  if (device.deviceId!==owner.deviceId || device.teamId!=='team' || device.userId!==owner.userId || device.actorId!==owner.userId) throw Error('invalid device')
  let timer
  try {
    const expires = new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('link timed out')),timeoutMs)})
    const reply=wire(await Promise.race([handle(wire(packet)),expires]))
    if (dropReply && packet.op==='steps-wait' && reply.skyberga?.status==='done') {
      dropReply=false
      log('lost a terminal response')
      throw Error('one reply lost')
    }
    return reply
  } finally {clearTimeout(timer)}
}
async function registered(turnKey) {
  const m=await skybergaModules(undefined,undefined,async()=>{})[0]()
  const bound=m.handlers({userId:owner.userId,teamId:'team',sessionId:owner.conversationId,turnKey,turnOrigin:'user',locale:lang})
  return m.definitions.map(definition=>({...definition,run:async raw=>{
    const run=bound[definition.name]
    if(!run||definition.name!=='skyberga_steps')throw Error('unknown selection')
    const result=await run(wire(raw))
    const data=result.structuredContent
    log('tool',raw.steps?.length??'wait',result.isError?'error':data?.status, data?.steps?.map(s=>[s.status,s.reason,s.ms].join(':')).join(',')??'')
    if (result.isError && data?.status==='unreachable')return wire(data)
    if (result.isError) throw Error('tool refused '+trim(result.content[0]?.text))
    if (mac) {
      const seen=data?.screen?.controls.filter(c=>['AXTextField','AXTextArea'].includes(c.role) || /^(protocol|bia|deliver|send form|\d{12})$/i.test(c.label)).map(c=>c.role+':'+(/^(name|email|message|protocol|bia|deliver|send form|\d{12})$/i.test(c.label)?c.label:c.label?'other':'empty'))
      log('window',JSON.stringify({controls:seen?.slice(0,10),count:data?.screen?.controls.length,left:data?.left?.length,file:data?.screen?.title.includes('nota.txt')}))
    }
    return wire(data)
  }}))
}
globalThis.fetch = async (input) => {
  if(String(input).startsWith('https://test.invalid/teams/team/skyberga/status?')) return Response.json({enabled:true,liveProviders:[]})
  throw Error('only local fixtures allowed')
}
const sent=[]
const ask = 'Preencha o formulário em http://localhost:8765/form com Ana e ana at lab. Envie o número do site a Bia no Recados e salve-o em nota.txt no TextEdit.'
const until = async (what,read,ms=10000) => {
  const end=performance.now()+ms
  while(performance.now()<end) {
    const x=await read()
    if (x) return x
    await delay(45)
  }
  throw Error('timeout: '+what)
}
function inspect(win,name) {
  const wc=win.webContents
  wc.on('preload-error',(_e,_p,err)=>log(name,'preload error',trim(err.message)))
  wc.on('console-message',(_e,level,message)=>{
    const s=_e.message??message
    if (name==='chat' && s?.startsWith('test-request ')) {
      const text=JSON.parse(s.slice(13))
      if(text!==ask) throw Error('unexpected request')
      sent.push(text)
      log('one input arrived',sent.length)
    } else if ((_e.level??level)==='error'||level===3) log(name,'renderer error',trim(s))
  })
  wc.on('did-finish-load',()=>log(name,'loaded'))
  wc.on('did-fail-load',(_e,code)=>log(name,'page failed',code))
  win.on('closed',()=>log(name,'closed'))
  if(name==='hud')for(const event of ['unresponsive','hide','minimize'])win.on(event,()=>log('window',test,event))
  return win
}
const js=(win,code)=>win.webContents.executeJavaScript(code,true)
const ui=(win,selector)=>js(win,`!!document.querySelector(${JSON.stringify(selector)})`)
const shot=async(win,name)=>{
  const image=await win.webContents.capturePage()
  writeFileSync(join(out,name+'.png'),image.toPNG())
}
const click=(win,selector)=>js(win,`document.querySelector(${JSON.stringify(selector)})?.click()`)
const snapshot=async(win)=>!win||win.isDestroyed()?'closed':js(win,`JSON.stringify({focused:document.hasFocus(),state:document.visibilityState,locale:document.documentElement.lang,hud:!!window.mexericaSkyberga,app:!!window.api,controls:[...document.querySelectorAll('button')].map(e=>e.ariaLabel||e.innerText).slice(0,12),text:document.body.innerText.slice(0,110)})`)
let hud,chat,sky
app.on('browser-window-created',(_e,win)=>{
  if(win.webContents.session===session.fromPartition('skyberga-hud')) hud=inspect(win,'hud')
})
async function open() {
  hud=null
  if(mac)chat.show()
  await until('Open Skyberga button',()=>ui(chat,'main button'))
  await click(chat,'main button')
  await until('new HUD',()=>hud)
  await until('real bar',()=>ui(hud,'[data-skyberga-bar]'))
  await delay(500)
  log('ready',await snapshot(hud))
  if(!await js(hud,'!!window.mexericaSkyberga && !window.api')) throw Error('isolation')
  await shot(hud,'ready-'+lang+'-'+theme)
}
async function compose(mode='typed') {
  const index=sent.length
  await click(hud,'[aria-expanded="false"]')
  await until('composer',()=>ui(hud,'input,textarea'))
  if (mode==='typed') {
    await js(hud,"document.querySelector('input,textarea').focus()")
    await hud.webContents.insertText(ask)
  } else {
    writeFileSync(join(process.env.LAB_ROOT,'phrase.txt'),ask)
    const mic='button[aria-pressed][aria-disabled]'
    const key = type=>js(hud,`document.querySelector('${mic}').dispatchEvent(new KeyboardEvent('${type}',{key:' ',code:'Space',bubbles:true,cancelable:true}))`)
    await key('keydown')
    await until('dictation opens',()=>ui(hud,mic+'[aria-pressed="true"]'))
    log('simulated speech waiting for transcript')
    await delay(650)
    await key('keyup')
  }
  await until('draft',()=>js(hud,`document.querySelector('input,textarea')?.value === ${JSON.stringify(ask)}`))
  await js(hud,`document.querySelector('input,textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}))`)
  await until('input reaches chat',()=>sent.length>index)
  if(sent.length!==index+1) throw Error('duplicate chat message')
  return sent.at(-1)
}
async function smoke(){
  await open()
  await compose(process.env.LAB_MODE)
  const {run}=(await registered(randomUUID())).find(d=>d.name==='skyberga_steps')
  const result=run({steps:[{action:'click',role:'AXButton',label:'Deliver',what:'message',to:'Bia',ends:'send'}]})
  await until('notice',()=>ui(hud,'[data-bar-cancel]'))
  log('show',await snapshot(hud))
  for (const second of [3,2,1]) {
    await until('visible second '+second,()=>js(hud,`document.querySelector('[data-bar-time]')?.textContent.includes('${second}')`),4700)
    log('second',second)
  }
  await shot(hud,'count-'+lang+'-'+theme)
  log('while',await snapshot(hud))
  await click(hud,'[data-bar-cancel]')
  const job=await result
  if(job.status!=='cancelled'||job.steps.at(-1)?.reason) throw Error('Cancel not confirmed')
  await click(hud,'[data-bar-end]')
  await until('Stop closes HUD',()=>hud.isDestroyed())
  log('smoke passed')
}
const ready=async (kind,value)=>{
  if(kind==='status')return snapshot(hud)
  if(!hud||hud.isDestroyed())return false
  if(kind==='button')return ui(hud,value)
  if(kind==='destination')return js(hud,`document.querySelector('[data-bar-destination]')?.textContent===${JSON.stringify(value)}`)
  return false
}
async function button(selector){
  const item=await js(hud,`(()=>{const b=document.querySelector(${JSON.stringify(selector)});if(!b)return null;const r=b.getBoundingClientRect();return {label:b.ariaLabel||b.innerText,x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  if(!item)throw Error('missing bar button')
  const frame=hud.getContentBounds()
  const args=[String(process.pid),item.label,'press',String(frame.x+item.x),String(frame.y+item.y)]
  const reply=await promisify(execFile)(join(process.env.LAB_ROOT,'clicar'),args,{timeout:4500}).catch(e=>e)
  const text=String(reply.stdout||'not reachable').trim()
  log('external',item.label,text.slice(0,129))
  if(text.startsWith('pressed'))return text.includes('on top true')
  if(!hud.isDestroyed())await click(hud,selector)
  log('fallback DOM',item.label)
  return false
}
async function start() {
try {
  log('boot',mac?'mac':'development')
  await app.whenReady()
  if(mac)app.setAccessibilitySupportEnabled(true)
  registerAppProtocolHandler()
  nativeTheme.themeSource=theme
  setActiveLocale(lang)
  for (const partition of [session.defaultSession,session.fromPartition('skyberga-hud')])
    partition.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,reply)=>reply({cancel:true}))
  const permissions=()=>readDesktopMacPermissions(screenHost(process.env.LAB_ROOT))
  ipcMain.handle('app:macPermissions',permissions)
  log('system grants',JSON.stringify(await permissions()))
  const data=join(app.getPath('userData'),'local-runtime')
  log('access before first boot',browsersAllowedHere(),computerGate(data)('screen'),computerGate(data)('apps'))
  macScreenApp(data,()=>process.env.LAB_ROOT,()=>{})
  log('saved access',browsersAllowedHere(),computerGate(data)('screen'),computerGate(data)('apps'))
  sky=startSkyberga()
  if(!sky) throw Error('feature not started')
  chat=inspect(new BrowserWindow({width:850,height:510,show:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,preload:join(root,'preload.cjs'),additionalArguments:['--mexerica-skyberga=app']}}),'chat')
  await chat.loadURL('app://./index.html')
  log('main ready',mac?'mac':'smoke')
  const ok=await exercises({open,select:()=>registered(randomUUID()),button,ready,hud:()=>hud,shot,until,log,draws,signals,js,lang,drop:()=>{dropReply=true}})
  await sky.dispose()
  app.exit(ok?0:2)
} catch(e) {
  log('failure',trim(e.message),trim(e.stack?.split('\n')[1]))
  log('chat state',await snapshot(chat).catch(()=>'?'))
  log('hud state',await snapshot(hud).catch(()=>'?'))
  app.exit(1)
}
}
void start()
