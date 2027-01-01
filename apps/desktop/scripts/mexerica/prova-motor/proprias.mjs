// "Só minhas": 10 pedidos da pessoa e 3 lembretes dela abrem; 10 mensagens com o código de um Agente não.
export default async (g) => {
  const { stack, note } = g, teamId = stack.teamId
  const { rest } = await g.traz('leave-helpers.ts')
  const loja = (await g.db.collection('vault_items').findOne({ name: 'LOJA_API_KEY' }))._id
  await g.poe('own', true)
  const { token } = await g.ana('POST', '/auth/cli-tokens', { teamId, name: 'Prova' })
  const agente = rest(stack, token)
  const c = { pessoa: 0, agente: 0, lembrete: 0 }, erros = []
  for (let n = 0; n < 10; n++) {
    let x = await g.pede(g.ana); await g.fim(x.m, 90)
    if (x.r.path) c.pessoa++; else erros.push(['pessoa', n, x.r])
    x = await g.pede(agente); await g.fim(x.m, 90)
    if (!x.r.path && x.r.error) c.agente++; else erros.push(['agente', n, x.r])
  }
  for (let n = 0; n < 3; n++) {
    const m = g.m(), de = g.log().length
    await g.ana('POST', '/agent/reminders', { teamId, sessionId: g.a.bot, kind: 'task', dueAt: new Date(Date.now() + 8000).toISOString(), timeZone: 'America/Sao_Paulo', text: `Abra ${g.chama('vault_get', { owner: g.eu, item: 'LOJA_API_KEY' })} E2E_DELIVERY:${m}` })
    const r = await g.resposta(de, 'vault_get'); await g.fim(m, 90)
    if (r.path) c.lembrete++; else erros.push(['lembrete', n, r])
  }
  const tenta = await agente('POST', `/teams/${teamId}/mexerica-projects/${g.proj.id}/workflows`, { name: 'x', sessionId: g.a.bot, stages: [] }).then(() => 'passou', (e) => String(e.message).slice(0, 160)); note('fluxo pelo código do Agente: ' + tenta)
  g.certo('só minhas: ' + JSON.stringify(c), c.pessoa === 10 && c.agente === 10 && c.lembrete === 3, { c, erros })
}
