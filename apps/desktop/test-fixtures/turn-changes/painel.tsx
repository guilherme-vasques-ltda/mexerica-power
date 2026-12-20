// Preview of the "What the Bot changed" panel with fictional data: light or dark, stacked or side by side.
import { createRoot } from 'react-dom/client'

import type { TaskChanges } from '../../shared/mexerica/task-changes'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
localStorage.setItem(
  'mexerica.turnChanges.layout',
  params.get('layout') === 'split' ? 'side-by-side' : 'stacked',
)
localStorage.setItem(
  'mexerica.turnChanges.colorBlind',
  params.get('colorBlind') === '1' ? 'on' : 'off',
)
document.documentElement.classList.add(theme)

const CHANGES: TaskChanges = {
  state: 'ready',
  base: '4f1c2a9b7d3e5f60718293a4b5c6d7e8f9012345',
  omittedFiles: 0,
  truncated: false,
  files: [
    {
      path: 'src/vitrine/CartaoProduto.tsx',
      status: 'modified',
      additions: 6,
      deletions: 2,
      patch: `@@ -12,9 +12,13 @@ export function CartaoProduto({ produto }: Props) {
   return (
     <article className="cartao">
       <h3>{produto.nome}</h3>
-      <p className="preco">{produto.preco}</p>
-      <span className="selo">Destaque</span>
+      <p className="preco">{formatarPreco(produto.preco)}</p>
+      {produto.estoque < 5 && (
+        <span className="selo selo-alerta">Últimas unidades</span>
+      )}
+      <span className="estoque">{produto.estoque} em estoque</span>
+      <BotaoComprar produto={produto} />
     </article>
   )
 }
`,
    },
    {
      path: 'src/vitrine/formatarPreco.ts',
      status: 'added',
      additions: 7,
      deletions: 0,
      patch: `@@ -0,0 +1,7 @@
+const moeda = new Intl.NumberFormat('pt-BR', {
+  style: 'currency',
+  currency: 'BRL',
+})
+
+export const formatarPreco = (valor: number) => moeda.format(valor)
+export const precoComPix = (valor: number) => moeda.format(valor * 0.95)
`,
    },
    {
      path: 'src/carrinho/Resumo.tsx',
      previousPath: 'src/carrinho/Total.tsx',
      status: 'renamed',
      additions: 2,
      deletions: 1,
      patch: `@@ -3,6 +3,7 @@ import { useCarrinho } from './useCarrinho'
 export function Resumo() {
   const { itens, subtotal } = useCarrinho()
-  return <p>Total: {subtotal}</p>
+  const frete = subtotal >= 100 ? 0 : 12
+  return <p>Subtotal: {subtotal} · Frete: {frete}</p>
 }
`,
    },
    {
      path: 'public/banner-natal.png',
      status: 'added',
      additions: 0,
      deletions: 0,
      omitted: 'binary',
    },
    {
      path: 'pnpm-lock.yaml',
      status: 'modified',
      additions: 48,
      deletions: 12,
      omitted: 'generated',
    },
  ],
}

Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'projectWorkspace' ? () => Promise.resolve(CHANGES) : () => Promise.resolve({}),
    },
  ),
})

await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
const { composerDraftKey } = await import('../../src/components/agent/panel/composerDrafts')
const { WorkspaceTabContext } = await import('../../src/hooks/useWorkspaceTab')
const { TurnChangesPanel } = await import('../../src/mexerica/turn-changes/TurnChangesPanel')

const SESSION_ID = 'demo-conversation'
const DRAFT_KEY = composerDraftKey('demo', SESSION_ID)

if (params.get('comment') === '1') {
  const { addCitation } = await import('../../src/mexerica/citations/citationStore')

  addCitation(DRAFT_KEY, {
    source: {
      kind: 'diff',
      filePath: 'src/vitrine/CartaoProduto.tsx',
      startLine: 15,
      endLine: 16,
      side: 'new',
    },
    excerpt:
      '+      <p className="preco">{formatarPreco(produto.preco)}</p>\n+      {produto.estoque < 5 && (',
    comment: 'Use o preço com Pix aqui também',
  })
}

export function Preview() {
  return (
    <div className="flex overflow-hidden bg-main text-main" style={{ height: '100vh' }}>
      <WorkspaceTabContext.Provider
        value={{
          conversationId: SESSION_ID,
          tabId: 'tab',
          refreshKey: 0,
          pollTick: 0,
          isActive: true,
        }}
      >
        <TurnChangesPanel teamId="demo" worktreeId="2f8c1d4e-6a7b-4c3d-9e1f-0a2b3c4d5e6f" visible />
      </WorkspaceTabContext.Provider>
    </div>
  )
}

createRoot(document.getElementById('root') ?? document.body).render(<Preview />)
