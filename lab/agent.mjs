import { setTimeout as wait } from 'node:timers/promises'

const structure = /^Preencha o formulário em (\S+) com (.+) e (.+)\. Envie o número do site a (\S+) no (\S+) e salve-o em (.+) no (\S+)\.$/
const numberOf = (screen) => screen?.controls.find(c => c.role === 'AXStaticText' && /^\d{12}$/.test(c.label))?.label
const field = ({role,label}, text) => ({ action:'type',role,...label && {label},text })
const send = ({role,label},what,to) => ({ action:'click',role,label,what,...to && {to}, ends:'send' })
const one = (screen,role,pattern) => {
  const found = screen?.controls?.filter(c=>c.role === role && pattern.test(c.label)) ?? []
  return found.length === 1 ? found[0] : null
}
const confirm = (r) => r.steps.some(s=>s.status==='done' && s.sentItem)

export async function answer(text, tools, log) {
  const goal = text.match(structure)
  const tool = tools.find(t => /across apps and sites/.test(t.description) && t.inputSchema.properties.work)
  if (!goal || !tool) throw Error('request not understood')
  const [,url,name,email,to,chat,note,editor] = goal
  if (new URL(url).origin !== 'http://localhost:8765' || chat!=='Recados' || editor!=='TextEdit' || to!=='Bia') throw Error('outside test')
  log('chose',tool.name)
  const facts={form:false,recipient:false,disk:false,wrong:false,recovered:false,notices:0}
  let screen
  const report = (why) => ({
    ...facts, why,
    answer: [
      facts.form ? 'O site mostrou o número '+facts.number+'.' : 'Não confirmei o envio do formulário.',
      facts.recipient ? `Apareceu uma mensagem enviada a ${to} com esse número.` : `Não confirmei o envio a ${to}.`,
      facts.disk ? `Confirmei que ${note} foi salva.` : 'Não confirmei que a nota foi salva.'
    ].join(' ')
  })
  const invoke=async (steps) => {
    let response = await tool.run({steps})
    const by=Date.now()+120000
    while(['running','paused'].includes(response.status)) {
      if (Date.now()>by) throw Error('waiting for overdue work')
      if (response.status==='paused') await wait(350)
      response = await tool.run({work:response.work})
    }
    screen=response.screen
    return response
  }
  const see=async (test) => {
    for (let i=0;i<6;i++) {
      if (test(screen)) return true
      await wait(250)
      const look=await invoke([])
      if (look.status!=='done') return false
    }
    return !!test(screen)
  }
  const reason = (r) => r.steps.at(-1)?.reason ?? r.status
  const approved = (r) => r.status==='done' && r.steps.every(s=>s.status==='done')
  try {
    const entered=await invoke([{action:'open_url',url}])
    if(!approved(entered)) return report('open:'+reason(entered))
    const contact=()=>one(screen,'AXTextField',/^(e-?mail|correio)$/i)
    const submit=()=>one(screen,'AXButton',/^(enviar|send)( (form|formulário))?$/i)
    const identity=()=>one(screen,'AXTextField',/^(name|nome)$/i)
    if(!await see(()=>contact() && submit())) return report('unseen form')
    const fill=(person)=>[field(person,name),field(contact(),email),send(submit(),'form')]
    let form=await invoke(fill({role:'AXTextField',label:'Nome completo'}))
    if (form.status==='failed' && form.steps.length===1 && form.steps[0].status==='failed' &&
        ['not_found','screen_unavailable','failed'].includes(reason(form))) {
      facts.wrong=true
      log('wrong field refused before effect',reason(form))
      if (!await see(()=>identity() && contact() && submit())) return report('unknown controls')
      log('fresh field from tool',identity().role,identity().label)
      form=await invoke(fill(identity()))
      facts.recovered=approved(form)
    }
    if (!approved(form)) return report('form:'+reason(form))
    if (!await see(numberOf)) return report('no receipt')
    const number=numberOf(screen)
    facts.number=number
    facts.form=true
    const opened=await invoke([{action:'open_app',app:chat}])
    if (!approved(opened)) return report('chat:'+reason(opened))
    const address=()=>one(screen,'AXButton',new RegExp('^'+to+'$'))
    const message=()=>one(screen,'AXTextField',/^(message|mensagem)$/i)
    const deliver=()=>one(screen,'AXButton',/^(send|deliver|enviar)$/i)
    if (!await see(()=>address() && message() && deliver())) return report('unseen conversation')
    const outgoing=send(deliver(),'message',to)
    const sent=await invoke([
      {action:'click',role:address().role,label:address().label},
      field(message(),'Seu número é '+number), outgoing,
    ])
    facts.recipient=confirm(sent)
    if (!approved(sent) || !facts.recipient) return report('message:'+reason(sent))
    const draft=await invoke([{action:'switch_app',app:editor}])
    if (!approved(draft)) return report('note:'+reason(draft))
    const body=()=>one(screen,'AXTextArea',/^$/)
    if(!await see(()=>screen?.title?.includes(note) && body()))return report('unseen document')
    const saved=await invoke([field(body(),'Número '+number), {action:'keys',keys:'cmd+s',what:'note',to:note}])
    facts.disk=saved.steps.at(-1)?.saved===true
    return report(approved(saved) && facts.disk ? 'confirmed' : 'save:'+reason(saved))
  } catch (error) {
    log('tool did not answer',error.message.slice(0,145))
    return report('no answer, no repetition')
  }
}
