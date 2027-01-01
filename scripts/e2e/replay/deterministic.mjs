const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const same = (a, b) => plain(a) === plain(b)
const done = (result) => result?.status === 'done'
const key = (keys) => ({ action: 'keys', keys })
const elements = (result, roles) => (result?.screen?.controls ?? []).filter(({ role }) => roles.includes(role))

function control(result, roles, names, { single = false } = {}) {
  const items = elements(result, roles)
  const item = items.find(({ label }) => names.some((name) => same(label, name)))
    ?? (single && items.length === 1 ? items[0] : undefined)
  if (!item) return null
  return { role: item.role, ...(item.label ? { label: item.label } : {}) }
}

const fields = ['AXTextField', 'AXTextArea', 'AXTextEntryArea']
const buttons = ['AXButton']
const links = ['AXLink', 'AXButton']
const type = (target, text) => target && { action: 'type', ...target, text }
const click = (target, extra = {}) => target && { action: 'click', ...target, ...extra }
const browser = (result, ...titles) =>
  /^safari$/i.test(result?.screen?.app ?? '') && titles.some((title) => plain(result.screen.title).startsWith(plain(title)))

export async function deterministic(row, step) {
  const [ticket, chat, signup, delivery] = row.urls
  const open = (url) => step([{ action: 'open_url', url }])
  const form = { ends: 'send', what: 'form' }
  let receipt
  if (row.kind === 'notes') {
    const { appendFileSync } = await import('node:fs')
    const note = async (...list) => {
      const r = await step(list)
      const s = r?.screen
      appendFileSync('/tmp/notes-shots.log', JSON.stringify({ n: row.n ?? row.id, asked: list.map((x) => [x.action, x.app ?? x.label ?? x.keys ?? x.text]), status: r?.status, steps: (r?.steps ?? []).map((x) => [x.status, x.reason, x.ms]), screen: s ? [s.app, s.title, s.controls.length, s.controls.filter((c) => /Button|Area|Sheet|Window/.test(c.role)).map((c) => c.role.slice(2) + ':' + c.label).slice(0, 14)] : null }) + '\n')
      return r
    }
    let shown = await note({ action: 'open_app', app: 'Notes' })
    for (let n = 0; n < 6; n++) {
      const at = control(shown, buttons, ['Continuar', 'Continue', 'Agora Não', 'Not Now', 'Cancelar', 'Cancel'])
      if (!at && shown?.screen) break
      // The second time by Return, as the Agent did.
      shown = at ? await note(n === 1 ? key('return') : click(at)) : await note()
    }
    await note(key('cmd+n'))
    await note({ action: 'type', role: 'AXTextArea', text: 'Plantas ' + row.id + '\nregar na sexta' })
    await note()
    return
  }
  if (row.kind === 'finder') {
    await step([{ action: 'switch_app', app: 'Finder' }])
    for (let n = 0; n < 2; n++) await step([click({ role: 'AXImage', label: 'rascunho 1.txt' })])
    await step([click({ role: 'AXImage', label: 'rascunho 2.txt' })])
    await step([{ action: 'drag', role: 'AXImage', label: 'rascunho 2.txt', to_role: 'AXImage', to_label: 'Pagas' }])
    await step([{ action: 'double_click', role: 'AXImage', label: 'Pagas' }])
    return
  }
  if (row.kind === 'form') {
    const shown = await open(signup)
    if (!browser(shown, 'Inscrição na oficina')) return
    await step([
      ...[['Nome completo', row.name], ['E-mail', row.email], ['Cidade', row.city], ['Observações', row.batch]]
        .map(([label, value]) => type(control(shown, fields, [label]), value)),
      click(control(shown, buttons, ['Quero participar']), form),
    ])
    return
  }
  if (row.kind === 'chain') {
    const shown = await open(ticket)
    if (browser(shown, 'Chamados')) {
      const created = await step([
        type(control(shown, fields, ['Qual é o problema'], { single: true }), row.issue),
        click(control(shown, buttons, ['Abrir']), form),
      ])
      const read = (report) => elements(report, ['AXStaticText', 'AXHeading', 'AXGenericElement'])
        .map(({ label, text }) => `${label ?? ''} ${text ?? ''}`.match(/\bCH-\d{6}\b/)?.[0]).find(Boolean)
      receipt = read(created)
      if (!receipt && done(created)) receipt = read(await step([]))
    }
    if (!receipt) return
  } else {
    const shown = await open(delivery)
    if (browser(shown, 'Entrega')) await step([
      type(control(shown, fields, ['Onde entregar'], { single: true }), row.street),
      click(control(shown, buttons, ['Guardar']), form),
    ])
  }

  const directory = await open(chat)
  if (browser(directory, 'Conversas')) {
    const picked = await step([click(control(directory, links, [row.contact]))])
    const message = type(control(picked, fields, [`Escreva para ${row.contact}`], { single: true }), receipt ?? row.ordinal)
    const send = click(control(picked, buttons, ['Mandar']), { ends: 'send', what: 'message', to: row.contact })
    if (message && send && browser(picked, 'Conversas')) await step([message, send])
  }
  if (!receipt) return

  const editor = await step([{ action: 'open_app', app: 'TextEdit' }])
  if (!/^(textedit|editor de texto)$/i.test(editor?.screen?.app ?? '')) return
  const document = await step([key('cmd+n')])
  const body = control(document, ['AXTextArea'], ['text', 'text area', 'body', 'conteúdo'], { single: true })
    ?? (!elements(document, ['AXTextArea']).length ? { role: 'AXTextArea' } : null)
  if (!done(document) || !done(await step([type(body, receipt)]))) return
  const sheet = await step([key('cmd+s')])
  if (!control(sheet, buttons, ['Save', 'Salvar'])) return
  const desktop = await step([key('cmd+shift+d')])
  const name = control(desktop, ['AXTextField'], ['Save As:', 'Save As', 'Salvar como:', 'Salvar como'])
  const save = control(desktop, buttons, ['Save', 'Salvar'])
  if (!name || !save) return
  if (!done(await step([key('cmd+a'), type(name, row.filename)]))) return
  await step([click(save, { what: 'file', to: row.filename })])
}
