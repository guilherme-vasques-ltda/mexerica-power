// Version history and trash for the Entregáveis preview (MEP-1307): fictional, nothing is sent.
import { BOT_LUME, PLAN_ID, PROJECT_ID, TASK_ASK, author, items } from './entregaveis-data'

import type { DeliverablesOperation } from '../../src/mexerica/projects-area/deliverables/contract'

const plan = () => items.find((entry) => entry.id === PLAN_ID)
const older = (content: string) =>
  content
    .replace('- Testar a vitrine no celular\n', '')
    .replace('Falta publicar para teste', 'Publicar depois da revisão')

function version(revision: number) {
  const current = plan()
  const bot = { ...author('demo'), by: 'bot' as const, botId: BOT_LUME, sessionId: TASK_ASK }

  return {
    revision,
    kind: 'plan',
    title: revision === 1 ? 'Plano da loja' : (current?.title ?? ''),
    folder: 'Documentos',
    status: 'in_progress',
    link: null,
    author: revision === 1 ? author('bia') : bot,
    createdAt: revision === 1 ? '2026-12-17T14:00:00.000Z' : '2026-12-19T18:10:00.000Z',
  }
}

const trashed = [
  { id: '28888888-8888-4888-8888-888888888888', kind: 'review', title: 'Revisão do checkout' },
  { id: '29888888-8888-4888-8888-888888888888', kind: 'task', title: 'Trocar as fotos da home' },
].map((entry, index) => ({
  ...entry,
  projectId: PROJECT_ID,
  folder: '',
  status: 'todo',
  link: null,
  source: author('demo'),
  revision: 1,
  createdAt: '2026-12-15T12:00:00.000Z',
  updatedAt: '2026-12-18T12:00:00.000Z',
  canManage: true,
  deletedAt: `2026-12-1${String(8 + index)}T16:00:00.000Z`,
  deletedBy: index === 0 ? 'bia' : 'demo',
  purgeAfter: `2027-01-1${String(7 + index)}T16:00:00.000Z`,
}))

/** The answer to a history or trash operation, or nothing when the operation is about something else. */
export function historyAnswer(op: DeliverablesOperation, screen: string) {
  const rows = screen === 'trashempty' ? [] : trashed

  if (op.kind === 'deliverableVersions')
    return { ok: true, value: { items: [version(2), version(1)] } }
  if (op.kind === 'deliverableVersion') {
    const content = plan()?.content ?? ''

    return {
      ok: true,
      value: {
        item: { ...version(op.revision), content: op.revision === 1 ? older(content) : content },
      },
    }
  }
  if (op.kind === 'deliverableTrash') return { ok: true, value: { items: rows } }

  return null
}
