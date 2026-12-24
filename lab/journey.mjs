import { createServer } from 'node:http'
import { randomInt } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { answer } from './agent.mjs'

const command=promisify(execFile)
const file=path=>fs.readFile(path,'utf8').catch(()=>'')
const stamp=()=>Math.round(performance.now())
const page=`<!doctype html><title>Test site</title><h1>Test site</h1><form id=f>
<label>Name <input id=n aria-label=Name></label><p><label>Email <input id=e aria-label=Email></label><p>
<button type=submit>Send form</button></form><div id=r></div>
<script>f.onsubmit=async(ev)=>{ev.preventDefault();const t=await(await fetch('/send',{method:'POST',body:n.value+'|'+e.value})).text();
r.innerHTML='<p>Protocol</p><p>'+t+'</p>'}</script>`

const changedPage=`<!doctype html><meta charset="utf-8"><title>Cadastro</title><h1>Cadastro</h1>
<form id=f hidden><label>Correio <input id=e aria-label=Correio></label><p>
<label>Nome <input id=n aria-label=Nome></label><p>
<button type=submit>Enviar formulário</button></form><div id=r></div>
<script>setTimeout(()=>{f.hidden=false},850)
f.onsubmit=async(ev)=>{ev.preventDefault();const t=await(await fetch('/send',{method:'POST',body:n.value+'|'+e.value})).text();
setTimeout(()=>{r.innerHTML='<p>Protocolo</p><p>'+t+'</p>'},600)}</script>`

export async function journeys({open,compose,select,notify,button,ready,hud,shot,until,log,draws,stopped}) {
  const forms=[]
  let changed=false
  const server=createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store')
    if(req.url==='/form' && req.method==='GET'){
      log('site opened',changed?'reordered':'original')
      res.setHeader('Content-Type','text/html; charset=utf-8')
      return res.end(changed?changedPage:page)
    }
    if(req.url!=='/send'||req.method!=='POST'){res.statusCode=404;return res.end()}
    let body=''
    req.setEncoding('utf8')
    req.on('data',part=>body+=part).on('end',()=>{
      const number=String(randomInt(100000000000,1000000000000))
      forms.push({body,number,time:stamp()})
      log('form arrived',forms.length,body==='Ana|ana at lab')
      res.end(number)
    })
  })
  await new Promise((resolve,reject)=>server.on('error',reject).listen(8765,'localhost',resolve))
  const verify=(what,ok)=>{log(ok?'pass':'FAIL',what);return !!ok}
  const stop=async()=>{
    if(!hud() || hud().isDestroyed())return false
    const at=stamp()
    const external=await button('[data-bar-end]')
    await until('Stop closes bar',()=>hud().isDestroyed(),5000)
    log('Stop times',external?'AX':'renderer',stamp()-at,'total',stopped()-at,'received')
    return external && stopped()>=at
  }
  const fresh=async()=>{
    for (const name of ['TextEdit','Recados','Safari']) await command('/usr/bin/pkill',['-x',name]).catch(()=>{})
    await wait(1800)
    await fs.writeFile('/tmp/recados.txt','')
    await fs.writeFile('/tmp/nota.txt','')
    await command('/usr/bin/open',['-a','TextEdit','/tmp/nota.txt'])
    await wait(2500)
    forms.length=0
  }
  const once=async (kind)=>{
    changed=kind.endsWith('-pt')
    const test=[]
    const check=(what,ok)=>test.push(verify(kind+' '+what,ok))
    await fresh()
    await open()
    const input=await compose(kind.split('-')[0])
    const tools=await select()
    const before=draws.length
    const from=stamp()
    let finished=false
    let paused=false
    const result=answer(input,tools,log).finally(()=>{finished=true})
    const noticed=async(name)=>{
      const next=await until('step '+name,async()=>finished?'finished':await ready('destination',name),165000)
      if(next==='finished')return false
      return true
    }
    if(await noticed('Bia')){
      await wait(200)
      await shot(hud(),kind+'-before-pause')
      check('pause by AX',await button('[data-bar-action="pause"]'))
      await until('paused bar',()=>ready('button','[data-bar-action="resume"]'),6000)
      paused=true
      const during=stamp()
      await command('/usr/bin/open',['-a','Safari'])
      await wait(3550)
      await shot(hud(),kind+'-paused')
      check('passed old deadline with no delivery',await file('/tmp/recados.txt')==='')
      check('continue by AX',await button('[data-bar-action="resume"]'))
      log('paused for',stamp()-during)
      if(await noticed('Bia')){
        await until('resumed view',()=>draws.length>=before+3||finished)
        if(!finished)await shot(hud(),kind+'-after-resume')
      }
    }
    const report=await result
    await notify(report.answer)
    const history=await file('/tmp/recados.txt')
    const disk=await file('/tmp/nota.txt')
    const item=forms[0]
    const counted=draws.slice(before).map(d=>({frames:d.frames,span:d.last-d.first,gap:d.gap,seconds:[...d.seconds]}))
    log(kind,'counts',JSON.stringify(counted))
    log(kind,'external',JSON.stringify({forms:forms.length,messages:history.trim().split('\n').filter(Boolean).length,wrong:/Caio/.test(history),saved:!!disk}))
    log(kind,'report',JSON.stringify(report))
    check('error corrected from controls',report.wrong&&report.recovered)
    check('single correct form',forms.length===1 && item.body==='Ana|ana at lab')
    check('unknown receipt read from screen',!!item&&report.number===item.number)
    check('paused and changed app',paused)
    check('two full notices and one interrupted',counted.length===3 && counted[0].span>=3000 && counted[1].span<3000 && counted[2].span>=3000 && counted[0].seconds.join('')==='321' && counted[2].seconds.join('')==='321')
    check('app saw message and it reached only Bia once',report.recipient && !!item && history==='Bia:Seu número é '+item.number+'\n')
    check('app saw save and it is on disk',report.disk && !!item && disk==='Número '+item.number)
    check('no wrong destination',!history.includes('Caio'))
    check('stop',await stop())
    log(kind,'whole ms',stamp()-from,'checks',test.filter(Boolean).length,'of',test.length)
    return test.every(Boolean)
  }
  try {
    if(process.env.LAB_TRIAL){
      await open()
      const tool=(await select()).find(t=>t.name==='skyberga_steps')
      const steps=[
        {action:'open_url',url:'http://localhost:8765/form'},
        {action:'type',role:'AXTextField',label:'Name',text:'Ana'},
        {action:'type',role:'AXTextField',label:'Email',text:'ana at lab'},
        {action:'click',role:'AXButton',label:'Send form',what:'form',ends:'send'}
      ]
      let result=await tool.run({steps})
      if(result.status==='running')result=await tool.run({work:result.work})
      const receipt=!!forms[0]&&result.screen?.controls.some(c=>c.label===forms[0].number)
      const outcome={status:result.status,detail:result.steps.map(s=>[s.status,s.reason??'',s.ms]),forms:forms.length,receipt}
      log('form sample',process.env.LAB_TRIAL,JSON.stringify(outcome))
      return result.status==='done'&&forms.length===1&&forms[0].body==='Ana|ana at lab'&&receipt
    }
    let passed=true
    for(const kind of ['typed','speech','speech-pt','typed-pt']) {
      log('begin',kind)
      try {
        const ok=await once(kind)
        passed=passed&&ok
      } catch(e) {
        log('FAIL',kind,e.message.slice(0,100).replace(/\/[^ ]+/g,'[path]'))
        passed=false
        log('status',await ready('status').catch(()=>'no HUD'))
        await stop().catch(()=>{})
      }
    }
    return passed
  } finally {
    server.close()
  }
}
