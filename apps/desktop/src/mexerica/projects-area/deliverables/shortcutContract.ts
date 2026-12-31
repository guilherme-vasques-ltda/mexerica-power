// A person's shortcuts to deliverables (MEP-2645): the operations and the requests they make.
export type DeliverableShortcutOperation =
  | { kind: 'deliverableShortcuts' }
  | { kind: 'addDeliverableShortcut'; projectId: string; deliverableId: string }
  | { kind: 'removeDeliverableShortcut'; shortcutId: string }

export const SHORTCUT_OPERATION_KINDS = [
  'deliverableShortcuts',
  'addDeliverableShortcut',
  'removeDeliverableShortcut',
] as const

const KINDS = new Set<unknown>(SHORTCUT_OPERATION_KINDS)

export const isShortcutOperation = (op: { kind?: unknown }): op is DeliverableShortcutOperation =>
  KINDS.has(op.kind)

/** The request for one shortcut operation, under the deliverables routes at `base`. */
export function shortcutRequest(
  base: string,
  op: DeliverableShortcutOperation,
  uuid: (value: unknown) => string,
): { method: 'GET' | 'PUT' | 'DELETE'; path: string } {
  switch (op.kind) {
    case 'deliverableShortcuts':
      return { method: 'GET', path: `${base}/shortcuts` }
    case 'addDeliverableShortcut':
      return {
        method: 'PUT',
        path: `${base}/${uuid(op.projectId)}/${uuid(op.deliverableId)}/shortcut`,
      }
    case 'removeDeliverableShortcut':
      return { method: 'DELETE', path: `${base}/shortcuts/${uuid(op.shortcutId)}` }
  }
}
