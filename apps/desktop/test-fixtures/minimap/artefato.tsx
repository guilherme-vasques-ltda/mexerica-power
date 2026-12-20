// Preview of the artifact viewer's document mini-map with fictional data: light or dark theme.
import { createRoot } from 'react-dom/client'

import type { ArtifactVersion } from '../../src/components/agent/artifacts/artifactPayload'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const apiCall = () => Promise.resolve({})

Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy({}, { get: () => apiCall }),
})

const DOCUMENT = `## O que muda

A vitrine nova mostra o preço e o estoque juntos no cartão de produto, sem precisar abrir cada item. A pessoa vê primeiro o que está disponível e o que está acabando.

Os selos de destaque continuam iguais, mas passam a aparecer só quando há uma informação útil para a compra.

## Produtos

Cada cartão passa a exibir até duas etiquetas curtas: uma para o estoque e outra para a categoria. O restante das informações fica na página do produto.

A lista aguenta até duzentos itens sem travar no celular e mantém o filtro ativo ao voltar da página de detalhes.

## Carrinho

O carrinho mostra o subtotal e avisa quando algum item saiu de estoque antes de fechar o pedido. A pessoa pode remover ou guardar o item para depois sem perder o restante.

O limite de quantidade por item continua em dez unidades, com a mensagem de aviso logo abaixo do campo.

## Entrega

O prazo é calculado pelo CEP e aparece antes da escolha do frete. Quando há mais de uma opção, a mais barata vem primeiro e a mais rápida vem marcada como recomendada.

Pedidos acima de cem reais continuam com frete grátis para a cidade de origem.

## Pagamento

O pagamento aceita Pix, cartão e boleto. O Pix mostra o desconto antes de gerar o código e avisa quando o pedido expira.

O cartão salvo só aparece para quem escolheu guardar os dados no perfil, e a confirmação continua na mesma tela.

## Passos

1. Ajustar a lista de produtos
2. Revisar o texto dos botões
3. Testar o carrinho no celular
4. Validar o cálculo de entrega
5. Conferir o pagamento com Pix
6. Publicar para teste

## O que ainda falta

- Confirmar as fotos com a Bia
- Revisar os textos de entrega e pagamento
- Publicar para teste

Depois da revisão da Bia, o time combina uma data para abrir a vitrine para as primeiras pessoas.`

const ARTIFACT_ID = 'plano-da-vitrine'
const SESSION_ID = 'demo-artifact-chat'

const { publishSessionArtifacts } = await import('../../src/lib/sessionArtifacts')
const { WorkspaceTabContext } = await import('../../src/hooks/useWorkspaceTab')
const { ArtifactView } = await import('../../src/views/ArtifactView')

await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const line: ArtifactVersion[] = [
  {
    artifactId: ARTIFACT_ID,
    title: 'Plano da vitrine',
    kind: 'markdown',
    content: DOCUMENT,
    toolCallId: 'call-1',
    version: 1,
  },
]

publishSessionArtifacts(Symbol('artifact preview'), SESSION_ID, new Map([[ARTIFACT_ID, line]]))

export function Preview() {
  return (
    <div className="flex flex-col overflow-hidden bg-main text-main" style={{ height: '100vh' }}>
      <WorkspaceTabContext.Provider
        value={{
          conversationId: SESSION_ID,
          tabId: 'tab',
          refreshKey: 0,
          pollTick: 0,
          isActive: true,
        }}
      >
        <ArtifactView teamId="demo" artifactId={ARTIFACT_ID} onAskAgent={() => null} />
      </WorkspaceTabContext.Provider>
    </div>
  )
}

createRoot(document.getElementById('root') ?? document.body).render(<Preview />)
