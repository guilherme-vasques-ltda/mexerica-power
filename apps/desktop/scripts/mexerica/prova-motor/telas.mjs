// As telas: o mesmo conteúdo da imagem aprovada, claro, escuro e da direita para a esquerda.
export default async (g) => {
  const { wait } = g; const p = () => g.page, t = g.stack.teamId
  const op = async (o) => { const r = await p().evaluate(([t, o]) => window.api.mexericaProjects(t, o), [t, { projectId: g.proj.id, ...o }]); if (!r.ok) throw new Error(JSON.stringify(r)); return r.value }
  const este = (await p().evaluate(() => window.api.vaultStatus())).thisDeviceId
  const id = async (n) => (await g.db.collection('vault_items').findOne({ name: n, userId: g.eu }))?._id
  if (!(await id('MEU_TOKEN_DE_TESTE'))) await p().evaluate((d) => window.api.vaultSet('MEU_TOKEN_DE_TESTE', 'ficticio-3', [d], null), este)
  const v = (await op({ kind: 'projectVault' })).audience.version
  for (const [n, on] of [['LOJA_API_KEY', true], ['PAGAMENTO_TESTE', false]]) { await op({ kind: 'placeVaultKey', item: await id(n), to: 'shared', on: true, audience: v }); if (!on) await op({ kind: 'placeVaultKey', item: await id(n), to: 'shared', on: false }) }
  await op({ kind: 'placeVaultKey', item: await id('MEU_TOKEN_DE_TESTE'), to: 'own', on: true })
  const certas = []
  for (const [nome, lingua, tema] of [['claro', 'pt-BR', 'light'], ['escuro', 'pt-BR', 'dark'], ['urdu', 'ur', 'light']]) {
    await p().evaluate(([l, t]) => { localStorage.setItem('nuphos.locale', l); localStorage.setItem('atlas.theme', t) }, [lingua, tema]); await p().reload(); await wait(7000)
    if (!(await p().locator('.project-home-rows').first().isVisible().catch(() => false))) { await p().locator('button').filter({ hasText: 'Loja Aurora' }).first().evaluate((e) => e.click()); await wait(3000); await p().getByRole('button', { name: g.palavra(lingua, 'Vault'), exact: true }).last().click(); await wait(2500) }
    await g.shot('tela-' + nome)
    const e = await p().evaluate(() => ({ dir: document.documentElement.dir, sobra: document.documentElement.scrollWidth - innerWidth, linhas: document.querySelectorAll('.project-home-rows li').length }))
    certas.push([nome, e, e.linhas === 3 && e.sobra <= 0 && (e.dir === 'rtl') === (lingua === 'ur')])
  }
  g.certo('telas claro, escuro e urdu', certas.every((c) => c[2]), certas)
  await p().evaluate(() => { localStorage.setItem('nuphos.locale', 'pt-BR'); localStorage.setItem('atlas.theme', 'light') }); await p().reload(); await wait(4000)
}
