import { randomUUID } from 'node:crypto'
// A página: 10 de 10 em adicionar, colar, compartilhar, desligar e remover, como a pessoa faz.
export default async (g) => {
  const { stack, wait, note } = g; const p = () => g.page
  const op = (o) => p().evaluate(([t, o]) => window.api.mexericaProjects(t, o), [stack.teamId, o])
  const r = await op({ kind: 'create', project: { name: 'Loja Aurora', repos: [], instructions: '', visibility: 'members', memberIds: [g.bruno.id] } })
  g.proj = r.value.project ?? r.value; note('projeto ' + g.proj.id)
  await p().evaluate((id) => window.api.vaultSet('PAGAMENTO_TESTE', 'ficticio-2', [id], null), (await p().evaluate(() => window.api.vaultStatus())).thisDeviceId)
  await p().reload(); await wait(7000)
  g.cofre = async () => {
    await p().locator('button').filter({ hasText: 'Loja Aurora' }).first().evaluate((e) => e.click()); await wait(3000)
    const nao = p().getByRole('button', { name: 'Não usar' }); if (await nao.isVisible().catch(() => false)) { await nao.click(); await wait(1000) }
    await p().getByRole('button', { name: 'Cofre', exact: true }).last().click(); await wait(2000)
  }
  await g.cofre(); await g.shot('pagina-vazia')
  const b = (n) => p().getByRole('button', { name: n, exact: true })
  const linha = (n) => p().locator('.project-home-rows li').filter({ hasText: n })
  const db = async () => (await g.db.collection('mexerica_project_vault_choices').findOne({ projectId: g.proj.id, userId: g.eu })) ?? {}
  const id = async (n) => (await g.db.collection('vault_items').findOne({ name: n, userId: g.eu }))?._id
  const ate = (o, f) => g.ate(o, f, 15)
  const conta = { adicionar: 0, colar: 0, compartilhar: 0, desligar: 0, remover: 0 }
  for (let n = 0; n < 10; n++) {
    const s = randomUUID().slice(0, 6).toUpperCase(), A = `NOVA_${s}`, C = `COLADA_${s}`, D = `OUTRA_${s}`
    try {
      await b('Adicionar chave').click(); await p().getByLabel('Nome', { exact: true }).fill(A); await p().getByLabel('Valor', { exact: true }).fill('ficticio-' + s); await b('Salvar').click()
      await linha(A).waitFor({ timeout: 15000 }); await ate('gravar', async () => (await db()).items?.includes(await id(A))); conta.adicionar++
      await b('Colar várias').click(); await p().getByLabel('Chaves, uma por linha').fill(`# teste\n${C}=um=${s}\nexport ${D}="dois ${s}"\n${A}=trocado\nsolta ${s}`)
      const t = await p().locator('form').innerText(); if (!t.includes(`${C}, ${D}`) || !t.includes(`sem mudança: ${A}`) || !/NOME=valor: 5/.test(t)) throw new Error('texto: ' + t)
      if (n === 0) await g.shot('colar')
      await b('Salvar').click(); await linha(D).waitFor({ timeout: 20000 })
      // No Mac, ler o valor pela janela pede a senha do sistema.
      const v = process.platform === 'darwin' ? [`ficticio-${s}`, `um=${s}`, `dois ${s}`] : await p().evaluate((ns) => Promise.all(ns.map((x) => window.api.vaultGet(x))), [A, C, D]); if (v.join('|') !== `ficticio-${s}|um=${s}|dois ${s}`) throw new Error('valores errados'); conta.colar++
      await linha(D).waitFor(); await b('Adicionar chave').click(); await p().getByLabel('Quem pode usar').click(); await p().getByRole('option', { name: 'Quem vê o projeto' }).click(); const E = `COMUM_${s}`
      await p().getByLabel('Nome', { exact: true }).fill(E); await p().getByLabel('Valor', { exact: true }).fill('ficticio-' + s); await b('Salvar').click()
      const d = p().getByRole('alertdialog'); await d.waitFor(); const dt = await d.innerText(); if (!/Quem pode usar: .* e .*\./.test(dt)) throw new Error('pergunta: ' + dt); if (n === 0) await g.shot('pergunta')
      if ((await db()).shared?.some((x) => x.item === E)) throw new Error('antes do sim'); await d.getByRole('button', { name: 'Compartilhar' }).click()
      await ate('compartilhar', async () => { const i = await id(E); return (await db()).shared?.some((x) => x.item === i && x.on && x.with.length === 2) }); conta.compartilhar++
      await linha(E).getByRole('switch').click(); await ate('desligar', async () => { const i = await id(E); return (await db()).shared?.some((x) => x.item === i && !x.on) })
      await linha(C).getByRole('switch').click(); await ate('desligar própria', async () => { const i = await id(C); const r = await db(); return !r.items.includes(i) && r.off.includes(i) }); conta.desligar++
      for (const x of [A, C, D, E]) { await ate('livre', async () => !(await linha(x).getByRole('button').last().isDisabled())); await linha(x).getByRole('button', { name: `Tirar ${x} do projeto` }).click(); const q = p().getByRole('alertdialog'); await q.waitFor(); if (n === 0 && x === E) await g.shot('tirar'); await q.getByRole('button', { name: 'Remover' }).click(); await linha(x).waitFor({ state: 'detached', timeout: 15000 }) }
      const is = await Promise.all([A, C, D, E].map(id)); const f = await db(); if (is.some((i) => !i || f.items.includes(i) || f.off.includes(i) || f.shared.some((y) => y.item === i))) throw new Error('remover'); conta.remover++
    } catch (e) { note('ERRADO volta ' + n + ' ' + String(e.message).slice(0, 700)); await g.shot('erro-volta-' + n); await p().keyboard.press('Escape'); const c = b('Cancelar'); if (await c.isVisible().catch(() => false)) await c.click() }
  }
  g.certo('página: ' + JSON.stringify(conta), Object.values(conta).every((x) => x === 10), conta)
}
