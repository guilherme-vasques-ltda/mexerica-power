import type { AxSnapshot } from '../ax-resolver.ts'

type Node = AxSnapshot['nodes'][number]

const node = (index: number, role: string, label: string, x: number, y: number): Node => ({
  index,
  parent_index: index === 0 ? null : 0,
  depth: index === 0 ? 0 : 1,
  role,
  label,
  frame: index === 0 ? { x: 0, y: 0, width: 800, height: 600 } : { x, y, width: 60, height: 20 },
  element_token: `s1:${String(index)}`,
})

/** A list of rows, each with a name and a button that says the same as the others. */
export function fakeWindow(names: readonly string[]): AxSnapshot {
  return {
    snapshot_id: 's1',
    pid: 1,
    window_id: 2,
    frontmost: true,
    observedAt: 0,
    surfaceIdentity: 'surface',
    windowFrame: { x: 0, y: 0, width: 800, height: 600 },
    displayId: '1',
    scale: 2,
    appName: 'Vendas',
    windowTitle: 'Pedidos',
    nodes: [
      node(0, 'AXWindow', '', 0, 0),
      ...names.flatMap((name, row) => [
        node(row * 2 + 1, 'AXStaticText', name, 20, 40 + row * 15),
        node(row * 2 + 2, 'AXButton', 'Abrir', 200, 40 + row * 15),
      ]),
    ],
  }
}
