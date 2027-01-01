// What was said in the shop's chats, with a card for each Trabalho the project's Agent started.
import { SHOP_LAUNCH, SHOP_RETURNS } from './shop-tasks'

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const said = (id: string, role: 'user' | 'assistant', text: string, ago: number) => ({
  id,
  role,
  createdAt: minutesAgo(ago),
  parts: [{ type: 'text', text }],
})
/** The Agent's reply, with a card for each Trabalho it started. */
const started = (reply: ReturnType<typeof said>, ...ids: string[]) => ({
  ...reply,
  parts: [
    ...reply.parts,
    ...ids.map((id) => ({
      type: 'tool',
      toolCallId: `start-${id}`,
      toolName: 'create_thread',
      input: { title: id },
      state: 'output-available',
      output: { threadId: id },
    })),
  ],
})

export const chats: Record<string, unknown[]> = {
  'bot-aurora': [
    said('b1', 'user', 'Prepare o lançamento da coleção de verão.', 14),
    started(
      said(
        'b2',
        'assistant',
        'Dividi em cinco partes e já comecei. A foto da capa e o banner dependem de você.',
        13,
      ),
      SHOP_LAUNCH,
    ),
    said('b3', 'user', 'Reescreva a página de trocas.', 12),
    started(said('b4', 'assistant', 'Comecei. Aviso quando der para conferir.', 11), SHOP_RETURNS),
  ],
  [SHOP_RETURNS]: [
    said('l1', 'user', 'Reescreva a página de trocas.', 70),
    said('l2', 'assistant', 'Reescrevi em quatro passos. Falta você conferir o prazo.', 62),
  ],
  'demo-f1': [
    said('f1', 'user', 'Escolha a foto da capa.', 9),
    said('f2', 'assistant', 'As 12 fotos estão separadas. Duas servem para a capa.', 3),
  ],
}
