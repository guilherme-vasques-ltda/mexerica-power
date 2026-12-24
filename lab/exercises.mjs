import { BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { McpClient, extract } from 'desk:local-runtime/mexerica/engine-bench/mcp-client.mjs'

const command=promisify(execFile)
const stamp=()=>Math.round(performance.now())
const file=path=>fs.readFile(path,'utf8').catch(()=>'')
const receive='/tmp/recados.txt'
const marker='/tmp/current-chat.txt'

async function inspectReceipt(text,kind,log) {
  const [pid,window_id]=(await file('/tmp/fixture-window.txt')).split(':').map(Number)
  if(!Number.isSafeInteger(pid)||pid<=1||!Number.isSafeInteger(window_id)||window_id<1)throw Error('missing fixture window')
  const reader=new McpClient(join(process.env.LAB_ROOT,'cua-driver'),{
    args:['mcp','--direct','--embedded'],
    env:{HOME:process.env.HOME,PATH:process.env.PATH,CUA_DRIVER_EMBEDDED:'1'}
  })
  try{
    await reader.initialize()
    const {data}=extract(await reader.callTool('get_window_state',{pid,window_id,tree_format:'elements',include_screenshot:false,include_accessibility_tree:true,session:'read-only-fixture'}))
    if(data?.pid!==pid||data?.window_id!==window_id)throw Error('wrong fixture window')
    const status=kind==='incoming'?'Received':'Delivered'
    const summary=({label,role,depth,parent_index,frame})=>({
      role:/^AX[A-Za-z]{1,24}$/.test(role)?role:'other',
      label:label===text?'body':label===status?'status':label?'other':'empty',
      depth,parent_index,frame:frame&&[frame.x,frame.y,frame.w,frame.h]
    })
    const displayed=data.observations??[]
    const elements=data.elements??[]
    log('shapes',kind,JSON.stringify({elements:elements.length,root:elements[0]?.role,displayed:displayed.map(summary).slice(0,20),truncated:data.observations_truncated}))
    const message=displayed.find(row=>row.role==='AXStaticText'&&row.label===text)
    const state=displayed.find(row=>row.role==='AXGroup'&&row.label===status)
    if(displayed.filter(row=>row.role==='AXStaticText'&&row.label===text).length!==1)throw Error('missing or duplicate static message')
    if(data.observations_truncated||state?.parent_index!==message?.parent_index||message.depth<=state?.depth)throw Error('incomplete display proof')
    return {message,state,prefixed:[...elements,...displayed].some(row=>/^Sent:|^Enviad[oa]:/i.test(row.label))}
  }finally{await reader.close()}
}

export async function exercises({open,select,button,ready,hud,shot,until,log,draws,signals,js,lang,drop}) {
  const counts=[]
  const external=async (name)=>{
    await fs.writeFile(marker,'')
    await command(join(process.env.LAB_ROOT,'abrir'),[name])
    return until('fixture state',()=>file(marker),3000)
  }
  const run=async kind=>{
    const failed=[]
    const check=(value,name)=>{if(!value)failed.push(name)}
    let cover
    const times=[]
    const trigger=async (selector,signal)=>{
      const from=stamp()
      const before=signals.length
      const outside=await button(selector)
      check(outside,signal+' external')
      const mark=await until('handler '+signal,()=>signals.slice(before).find(s=>s.action===signal&&s.completed),4000)
      times.push([signal,mark.received-from,mark.completed-mark.received])
      if(signal==='stop')check(mark.completed-from<=300,'stop time')
    }
    await command('/usr/bin/pkill',['-x','Recados']).catch(()=>{})
    await wait(500)
    await fs.writeFile(receive,'')
    await open()
    const {run:invoke}=(await select()).find(d=>d.name==='skyberga_steps')
    if(kind==='saved'){
      const path='/tmp/receipt-note.txt'
      await fs.writeFile(path,'')
      await command('/usr/bin/open',['-a','TextEdit',path])
      await wait(1550)
      const words='A single saved item'
      const steps=[
        {action:'switch_app',app:'TextEdit'},
        {action:'type',role:'AXTextArea',text:words},
        {action:'keys',keys:'cmd+s',what:'note',to:'receipt-note.txt'}
      ]
      const first=await invoke({steps})
      const written=await file(path)
      const mark=(await fs.stat(path,{bigint:true})).mtimeNs
      const second=await invoke({steps})
      const key=await invoke({steps:[{action:'keys',keys:'cmd+s'}]})
      check(first.status==='done'&&first.steps.at(-1).saved&&written===words,'first save')
      check(second.steps.at(-1)?.reason==='already_handled','recorded save')
      check(key.steps.at(-1)?.reason==='already_handled','recorded shortcut')
      check((await fs.stat(path,{bigint:true})).mtimeNs===mark&&await file(path)===written,'not rewritten')
      log('trial',JSON.stringify({kind,lang,ok:!failed.length,failed,first:first.status,second:second.steps.at(-1)?.reason,key:key.steps.at(-1)?.reason}))
      return !failed.length
    }
    const active=await invoke({steps:[{action:'open_app',app:'Recados'}]})
    if(active?.status!=='done')throw Error('chat unavailable')
    const base=draws.length
    const text='Test '+kind
    const send=kind==='implicit'?{label:'Send',to:'Bia',what:'message'}:{label:'Deliver',ends:'send',what:'message',to:'Bia'}
    if(kind==='unstated')delete send.ends
    if(kind==='silent')await external('silent')
    if(kind==='incoming')await external('incoming')
    if(kind==='return')await external('focus')
    if(kind==='not-named')delete send.to
    if(kind==='other')await external('Bia Helena')
    if(kind==='not-form'){
      delete send.to
      send.what='form'
    }
    const steps=[
      {action:'type',role:'AXTextField',label:'Message',text},
      kind==='return'?{action:'keys',keys:'return',what:'message',to:'Bia',ends:'send'}:{action:'click',role:'AXButton',...send}
    ]
    let finished=false
    let current
    let extra=''
    const received=async raw=>invoke(raw).catch(e=>({status:e.message.includes('policy_denied')?'denied':'error',steps:[]}))
    const next=received({steps}).then(r=>{finished=true;current=r;return r})
    const shown=await until('visible or over',()=>finished?'over':draws.length>base&&'seen',40000)
    if (shown==='seen'){
      await wait(130)
      await shot(hud(),kind+'-notice')
      if(['cancel','implicit','unstated'].includes(kind))await trigger('[data-bar-cancel]','holdCancel')
      if(kind==='late'){
        await until('last second',()=>draws.at(-1).seconds.has('1'),4700)
        await wait(530)
        await shot(hud(),kind+'-last')
        await trigger('[data-bar-cancel]','holdCancel')
      }
      if(kind==='stop'||kind==='paused-stop'){
        if(kind==='paused-stop'){
          await trigger('[data-bar-action="pause"]','pause')
          await until('pause',()=>ready('button','[data-bar-action="resume"]'))
        }
        await trigger('[data-bar-end]','stop')
        await until('closed',()=>hud().isDestroyed(),5000)
      }
      if(kind==='hidden')hud().hide()
      if(kind==='reload')hud().webContents.reload()
      if(kind==='hung'){
        void js(hud(),'(()=>{const end=performance.now()+1750;while(performance.now()<end){};return true})()').catch(()=>{})
      }
      if(kind==='covered'){
        cover=new BrowserWindow({...hud().getBounds(),show:false,focusable:false,frame:false,backgroundColor:'#333333',webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
        cover.setAlwaysOnTop(true,'screen-saver',1)
        cover.showInactive()
        check(cover.isVisible(),'cover visible')
      }
      if(kind==='swapped')check((await external('Caio')).startsWith('Caio|'),'conversation switched')
      if(['same','draft','switched-draft','switched-recipient','switched-same','edited-during'].includes(kind)){
        await trigger('[data-bar-action="pause"]','pause')
        await until('pause',()=>ready('button','[data-bar-action="resume"]'))
        if(kind==='draft')check((await external('edit')).endsWith('draft'),'draft changed')
        if(kind.startsWith('switched-')){
          await fs.writeFile('/tmp/other.txt','')
          await command('/usr/bin/open',['-a','TextEdit','/tmp/other.txt'])
          await wait(650)
          if(kind==='switched-draft')check((await external('edit')).endsWith('draft'),'draft changed behind another window')
          if(kind==='switched-recipient')check((await external('Caio')).startsWith('Caio|'),'other contact while paused')
        }
        await wait(3250)
        check(!await file(receive),'nothing during pause')
        await shot(hud(),kind+'-paused')
        await trigger('[data-bar-action="resume"]','resume')
        if(kind==='edited-during'){
          await until('next notice',()=>draws.length===base+2,9000)
          await wait(450)
          check((await external('edit')).endsWith('draft'),'changed during countdown')
        }
      }
      if(kind==='lost')drop()
      if(kind==='running'){
        const a=await received({steps:[]})
        const b=await received({steps})
        check(a.status==='error'&&b.status==='error','no parallel list')
      }
    }
    current=await next
    if(kind==='lost'){
      check(current.status==='unreachable'&&current.work,'recoverable work id')
      if(current.work)current=await received({work:current.work})
    }
    if(cover)cover.destroy()
    if(kind==='draft'||kind==='switched-draft'){
      check(current.left?.length===1&&current.left[0]?.label==='Deliver','remaining send only')
      const repeated=await received({steps:current.left??[]})
      const byKey=await received({steps:[{action:'keys',keys:'return',what:'message',to:'Bia',ends:'send'}]})
      extra=[repeated.steps?.at(-1)?.reason??repeated.status,byKey.steps?.at(-1)?.reason??byKey.status]
      check(repeated.status==='failed'&&byKey.status==='failed','changed draft remains blocked')
      check(extra.every(reason=>reason==='target_changed'),'remaining list and Return name the change')
      check(draws.length===base+1,'no new countdown for edited draft')
    }
    const trace=draws.slice(base).map(d=>[d.frames,d.last-d.first,d.gap,[...d.seconds].join('')])
    const reason=current.steps?.at(-1)?.reason
    const complete=['lost','running','silent','same','switched-same','return'].includes(kind)
    if(kind==='silent'||kind==='lost'||kind==='incoming'){
      const again=await received({steps})
      extra=again.steps?.at(-1)?.reason??again.status
      check(extra==='already_handled','no replay')
    }
    if(kind==='cancel'){
      const repeated=await received({steps})
      extra=repeated.status
      check(extra==='cancelled' && draws.length===base+1,'no further notice or send')
    }
    if(['cancel','silent','lost'].includes(kind)){
      const path=`/tmp/another-${kind}.txt`
      const words=`A separate note after ${kind}`
      await fs.writeFile(path,'')
      await command('/usr/bin/open',['-a','TextEdit',path])
      await wait(1550)
      const changed=await received({steps:[
        {action:'switch_app',app:'TextEdit'},
        {action:'type',role:'AXTextArea',text:words},
        {action:'keys',keys:'cmd+s',what:'note',to:`another-${kind}.txt`}
      ]})
      check(changed.steps.at(-1)?.saved && (await file(path))===words,'independent note')
      const back=await received({steps:[{action:'switch_app',app:'Recados'},steps[1]]})
      const after=back.steps.at(-1)?.reason??back.status
      check(after===(kind==='cancel'?'cancelled':'already_handled'),'still not repeated')
      check(draws.length===base+1,'no second notice')
      extra=[extra,changed.status,after]
    }
    if(['other','not-named','not-form'].includes(kind)){
      check(shown==='over','no countdown')
      check(['recipient_unknown','target_changed'].includes(reason),'target refused')
      check((await external('inspect')).endsWith('empty'),'nothing typed')
    }else check(shown==='seen','notice present')
    if(['implicit','unstated','cancel','late'].includes(kind))check(current.status==='cancelled'&&!reason,'person cancelled')
    if(kind==='late')check(trace[0]?.[3]==='321'&&trace[0][1]>=2200,'last second')
    if(['hidden','hung','reload','covered'].includes(kind))check(current.status==='cancelled'&&reason==='notice_unavailable','notice lost')
    if(['same','switched-same','edited-during'].includes(kind))check(trace.length===2&&trace[1][1]>=3000&&trace[1][3]==='321','new countdown')
    if(['draft','swapped','switched-draft','switched-recipient','edited-during'].includes(kind))check(current.status==='failed'&&reason==='target_changed','changed target')
    if(kind==='switched-recipient')check(trace.length===1,'no new countdown for another recipient')
    if(kind==='silent')check(current.status==='uncertain'&&!current.steps?.at(-1)?.sentItem,'no proof')
    if(kind==='incoming')check(current.status==='done'&&!current.steps?.at(-1)?.sentItem,'incoming echo is not a receipt')
    if(complete&&kind!=='silent')check(current.status==='done'&&current.steps?.at(-1)?.sentItem,'verified sent item')
    let message,state
    if((complete&&kind!=='silent')||kind==='incoming'){
      const observed=await inspectReceipt(text,kind,log)
      message=observed.message
      state=observed.state
      check(message?.role==='AXStaticText'&&state,'separate text and status')
      check(!observed.prefixed,'no prefixed receipt')
      check(!current.screen?.controls.some(c=>c.label===text),'display-only text is not a control')
    }
    if(kind.includes('stop')||['cancel','late','implicit','hidden','hung','covered','reload'].includes(kind))await wait(3550)
    const body=await file(receive)
    if(kind.includes('stop'))check(hud().isDestroyed()&&!readyWindow(),'remained stopped')
    check(complete?body==='Bia:'+text+'\n':body==='','external effect')
    const result={kind,lang,ok:!failed.length,failed,trace,times,report:current.status,reason,extra,messages:body.trim().split('\n').filter(Boolean).length,other:body.includes('Caio:')||body.includes('Bia Helena:'),sentItem:current.steps?.at(-1)?.sentItem===true,bodyRole:message?.role,statusRole:state?.role}
    log('trial',JSON.stringify(result))
    return result.ok
  }
  const readyWindow=()=>BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().endsWith('skyberga-hud.html'))
  const list=lang==='ur'?['late','same','stop']:['cancel','late','implicit','unstated','hidden','covered','reload','hung','stop','paused-stop','same','draft','switched-recipient','switched-draft','swapped','other','not-named','not-form','running','silent','lost','saved','return','switched-same','edited-during','incoming']
  for(const name of list){
    try{
      counts.push(await run(name))
    }catch(e){
      counts.push(false)
      log('FAIL',name,e.message.replace(/\/[^ ]+/g,'[path]').slice(0,100))
    }finally{
      for(const w of BrowserWindow.getAllWindows()){
        if(w===hud()||w.webContents.getURL()==='about:blank'||!w.webContents.getURL())w.destroy()
      }
      await wait(450)
    }
  }
  log('outcomes',lang,counts.filter(Boolean).length,'of',counts.length)
  return counts.every(Boolean)
}
