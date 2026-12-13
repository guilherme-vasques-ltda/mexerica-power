// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Plan, Snapshot } from '../../src/mexerica/plugins/contract'

const minute = 60_000
const start = Date.parse('2026-12-13T20:30:00.000Z')
const at = (minutes: number) => new Date(start + minutes * minute).toISOString()
const capyLabel = 'capy · project_01DEMO0000000000000000000'
const prompt =
  'Revise a velocidade de carregamento do app desktop. Meça o tempo de inicialização, identifique os gargalos e entregue um relatório em português com as medições e as recomendações.'

export const chatPlans: Plan[] = [
  {
    id: 'cancelled',
    revision: 'r1',
    sessionId: 'private',
    botId: 'bento',
    project: 'Mexerica Power',
    state: 'cancelled',
    createdAt: at(1),
    steps: [{ destination: 'capy', prompt, result: false, status: 'cancelled', label: capyLabel }],
  },
  {
    id: 'sent',
    revision: 'r1',
    sessionId: 'private',
    botId: 'bento',
    project: 'Mexerica Power',
    state: 'closed',
    createdAt: at(4),
    steps: [
      {
        destination: 'capy',
        prompt,
        result: false,
        status: 'completed',
        label: capyLabel,
        remote: { id: 'jam_01DEMO0000000000000000000', status: 'completed' },
      },
    ],
  },
]
export const chatMessages = [
  { id: 'm1', mine: true, at: at(0), text: 'Manda ao Capy revisar a velocidade do app desktop.' },
  {
    id: 'm2',
    mine: false,
    at: at(2),
    text: 'Cancelei aquele rascunho. Preparei outro com o texto ajustado.',
  },
  { id: 'm3', mine: true, at: at(3), text: 'Pode mandar.' },
  {
    id: 'm4',
    mine: false,
    at: at(6),
    text: 'Enviou, sim! O Capy recebeu a tarefa no projeto "Mexerica Power" e está trabalhando nela.',
  },
  { id: 'm5', mine: true, at: at(8), text: 'Ótimo. E agora, o que falta no checkout?' },
  {
    id: 'm6',
    mine: false,
    at: at(9),
    text: 'Falta revisar a duplicação de pedidos. Quer que eu prepare um plano para isso?',
  },
]

export function chatSnapshot(base: Snapshot, draft?: Plan): Snapshot {
  return { ...base, plans: [...chatPlans, ...(draft ? [draft] : [])] }
}
