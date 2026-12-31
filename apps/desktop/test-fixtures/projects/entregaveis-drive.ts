// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The person's Drive in the Entregáveis preview, with shortcuts (MEP-2645): fictional, nothing is sent.
import { FILE_ID, PLAN_ID, PROJECT_ID, SPEC_ID, items } from './entregaveis-data'

import type { DriveOperation } from '../../src/mexerica/drive/contract'
import type { DeliverablesOperation } from '../../src/mexerica/projects-area/deliverables/contract'

let shortcuts = [PLAN_ID, SPEC_ID, 'gone']
const at = '2026-12-18T12:00:00.000Z'
const copy = {
  id: 'copia',
  scope: 'personal',
  title: 'Cópia de Projeto v2 · Tabela de frete',
  folder: '',
  version: 1,
  updatedAt: at,
  ownerId: 'demo',
  template: false,
  archived: false,
  canManage: true,
  canEdit: true,
  canPublish: false,
}

export async function driveAnswer(_team: string, op: DriveOperation) {
  switch (op.kind) {
    case 'capabilities':
      return { ok: true, value: { botStorageDocuments: true, driveApprovedCopies: true } }
    case 'browser':
      return { ok: true, value: { available: true } }
    case 'choices':
      return { ok: true, value: { bots: [], users: [], groups: [] } }
    case 'list':
      return { ok: true, value: [copy] }
    case 'files':
      return { ok: true, value: { canWrite: true, folders: ['Documentos', 'Entregas'], files: [] } }
    default:
      return { ok: false, status: 404, message: 'Not found' }
  }
}

export function shortcutAnswer(op: DeliverablesOperation) {
  if (op.kind === 'addDeliverableShortcut') {
    shortcuts = [...new Set([op.deliverableId, ...shortcuts])]

    return { ok: true, value: { id: op.deliverableId } }
  }
  if (op.kind === 'removeDeliverableShortcut') {
    shortcuts = shortcuts.filter((id) => id !== op.shortcutId)

    return { ok: true, value: {} }
  }
  if (op.kind !== 'deliverableShortcuts') return undefined
  const rows = shortcuts.map((id) => {
    const item = items.find((entry) => entry.id === id)

    return item
      ? { id, available: true, project: { id: PROJECT_ID, name: 'Loja da Ana' }, item }
      : { id, available: false }
  })

  return { ok: true, value: { items: rows } }
}

export const CARD_PART = {
  type: 'tool' as const,
  toolCallId: 'demo-entregavel',
  toolName: 'mcp__nuphos-tools__project_deliverables',
  state: 'output-available' as const,
  input: { action: 'create' },
  output: { item: { id: FILE_ID, projectId: PROJECT_ID } },
}
