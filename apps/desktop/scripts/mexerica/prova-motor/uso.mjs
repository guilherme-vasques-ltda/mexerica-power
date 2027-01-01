import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
// Quem usa: a chave compartilhada no pedido de cada pessoa, no app e no servidor de verdade.
export default async (g) => {
  g.traz ??= (f) => import(process.env.PROVA_REPO + '/scripts/e2e/' + f); g.marcaErro = 'E2E_ERRO'
  g.erra = async () => { writeFileSync(g.solta, ''); await wait(1500); rmSync(g.solta, { force: true }) }
  g.palavra ??= (l, k) => ({ 'pt-BR': 'Cofre', ur: 'والٹ' })[l] ?? k
  const { stack, note, wait } = g; const { joinTeam } = await g.traz('dashboard-scenarios.ts'); const { rest } = await g.traz('leave-helpers.ts')
  g.carla = await joinTeam(stack, 'carla'); g.dela = rest(stack, g.carla.token); const teamId = stack.teamId
  for (const s of [g.a.bot, g.a.chat]) await g.db.collection('agent_conversations').updateOne({ sessionId: s }, { $set: { mexericaProjectId: g.proj.id } })
  await g.ana('POST', `/agent/conversations/${g.a.chat}/participants?teamId=${teamId}`, { teamId, userIds: [g.carla.id] })
  const loja = (await g.db.collection('vault_items').findOne({ name: 'LOJA_API_KEY' }))._id
  const vault = (o) => g.page.evaluate(([t, o]) => window.api.mexericaProjects(t, o), [teamId, { projectId: g.proj.id, ...o }])
  g.poe = async (to, on, item = loja) => { const v = (await vault({ kind: 'projectVault' })).value; const r = await vault({ kind: 'placeVaultKey', item, to, on, ...(to === 'shared' && on ? { audience: v.audience.version } : {}) }); if (!r.ok) throw new Error('poe ' + JSON.stringify(r)); return r }
  g.pede = async (quem, extra = '') => { const m = g.m(), de = g.log().length; await g.diz(quem, g.a.chat, `Abra ${g.chama('vault_get', { owner: g.eu, item: 'LOJA_API_KEY' })}\n${extra} E2E_DELIVERY:${m}`); return { m, de, r: await g.resposta(de, 'vault_get') } }
  const some = async (path, s = 20) => !!path && g.ate('sumir', () => !existsSync(path), s).then(() => true, () => false)
  const c = { bruno: 0, sumiu: 0, desligada: 0, fora: 0, fora_no_meio: 0, removida: 0 }; const erros = []
  await g.poe('shared', true)
  for (let i = 0; ; i++) { const de = g.log().length, m = g.m(); await g.diz(g.ana, g.a.chat, `Liste ${g.chama('vault_list', {})} E2E_DELIVERY:${m}`); const l = await g.resposta(de, 'vault_list'); await g.fim(m); if (l.items?.length) break; if (i > 20) throw new Error('o computador não viu a chave ' + JSON.stringify(l)); await wait(2000) }
  for (let n = 0; n < (+process.env.VOLTAS || 10); n++) {
    await g.poe('shared', true)
    let x = await g.pede(g.dele, 'E2E_WAIT_RELEASE'); if (x.r.path && existsSync(x.r.path) && readFileSync(x.r.path, 'utf8') === g.valor) c.bruno++; else erros.push(['bruno', x.r])
    if (n % 2) { await g.diz(g.dela, g.a.chat, 'E eu?'); } const meio = n % 2 ? await some(x.r.path) : null
    if (n % 2 === 0) { await g.poe('shared', false); if (await some(x.r.path, 8)) c.fora_no_meio++; else erros.push(['desligar no meio', n]) } else if (meio) c.fora_no_meio++; else erros.push(['carla no meio', n])
    writeFileSync(g.solta, ''); await g.fim(x.m, 60); await wait(1500); rmSync(g.solta, { force: true })
    await g.poe('shared', true); x = await g.pede(g.dele); await g.fim(x.m, 60); if (await some(x.r.path)) c.sumiu++; else erros.push(['fim', x.r])
    x = await g.pede(g.dela); await g.fim(x.m, 60); if (!x.r.path && x.r.error) c.fora++; else erros.push(['fora', x.r])
    await g.poe('shared', false); x = await g.pede(g.dele); await g.fim(x.m, 60); if (!x.r.path) c.desligada++; else erros.push(['desligada', x.r])
    await g.poe('none', false); x = await g.pede(g.dele); await g.fim(x.m, 60); if (!x.r.path) c.removida++; else erros.push(['removida', x.r])
  }
  g.certo('uso: ' + JSON.stringify(c), Object.values(c).every((v) => v === 10), { c, erros })
  const fora = rest(stack, g.carla.token); const tenta = []
  for (const [m, rota, corpo] of [['GET', '/vault'], ['POST', '/vault/keys', { item: loja, to: 'shared', on: true }], ['POST', '/vault/keys', { item: loja, to: 'none', on: false }]]) tenta.push(await fora(m, `/teams/${teamId}/mexerica-projects/${g.proj.id}${rota}`, corpo).then(() => 'passou', (e) => String(e.message).slice(0, 120)))
  g.certo('quem não vê o projeto não lê nem muda a página', tenta.every((t) => t !== 'passou'), tenta); note(JSON.stringify(tenta))
  // O pedido acaba em erro: o Agente morre com a chave aberta.
  await g.poe('shared', true); let erro = 0
  for (let n = 0; n < 3; n++) { const x = await g.pede(g.dele, 'E2E_WAIT_RELEASE ' + g.marcaErro); const havia = existsSync(x.r.path ?? '/nada'); await g.erra(); if (havia && await some(x.r.path, 60)) erro++; else note('erro ' + JSON.stringify([havia, x.r])); await wait(6000) }
  g.certo('pedido que termina em erro: a chave some', erro === 3, erro)
  note('linhas presas: ' + (await g.linhas()).length)
}
