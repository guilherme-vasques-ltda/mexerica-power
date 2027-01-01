// The drawn screen as measured: its lines of text with where the letters really are, and its painted
// shapes. Read from Chromium's own snapshot, so nothing runs inside the page.

/** The parts of `DOMSnapshot.captureSnapshot` read here, for its first document. */
export type Snapshot = {
  strings: string[]
  documents: {
    nodes: {
      parentIndex: number[]
      nodeName: number[]
      backendNodeId?: number[]
      attributes?: number[][]
    }
    layout: { nodeIndex: number[]; bounds: number[][]; styles: number[][]; text: number[] }
    textBoxes: { layoutIndex: number[]; bounds: number[][]; start?: number[]; length?: number[] }
  }[]
}

/** The computed styles the snapshot is asked for, in this order. */
export const SNAPSHOT_STYLES = [
  'overflow-x',
  'overflow-y',
  'visibility',
  'opacity',
  'display',
  'font-family',
  'font-size',
  'background-color',
  'background-image',
  'border-top-width',
  'border-bottom-width',
  'padding-top',
]

export type Box = { x: number; y: number; width: number; height: number }
export type Line = Box & {
  text: string
  size: number
  baseline: number
  family: string
  /** The block that sets its line height, by its place among the nodes. */
  block: number
  /** The nearest painted box behind it, and its top; the page itself is not one. */
  backdrop?: { node: number; y: number }
}
export type Shape = Box & { node: number; kept: boolean }

type Page = Snapshot['documents'][number]

/** The font's own ascent and descent, which place the baseline, in parts of its size. */
const METRICS: Record<string, { ascent: number; descent: number }> = {
  anton: { ascent: 1.176, descent: 0.329 },
  'archivo black': { ascent: 0.878, descent: 0.21 },
  fraunces: { ascent: 0.978, descent: 0.255 },
  nunito: { ascent: 1.011, descent: 0.353 },
  'nunito variable': { ascent: 1.011, descent: 0.353 },
}

const box = ([x = 0, y = 0, width = 0, height = 0]: number[] = []): Box => ({ x, y, width, height })

export function styleReader({ strings }: Snapshot, { layout }: Page) {
  return (at: number, name: string) =>
    strings[layout.styles[at]?.[SNAPSHOT_STYLES.indexOf(name)] ?? -1] ?? ''
}

/** The node and every one above it. */
export function* upFrom({ nodes }: Page, from: number) {
  for (let node = from; node >= 0; node = nodes.parentIndex[node] ?? -1) yield node
}

export function measure(snapshot: Snapshot): { lines: Line[]; shapes: Shape[] } {
  const [page] = snapshot.documents

  if (!page) return { lines: [], shapes: [] }
  const { nodes, layout, textBoxes } = page
  const { strings } = snapshot
  const style = styleReader(snapshot, page)
  const layoutOf = new Map(layout.nodeIndex.map((node, at) => [node, at]))
  const shown = (at: number) => style(at, 'visibility') !== 'hidden' && style(at, 'opacity') !== '0'
  const nameOf = (node: number) => (strings[nodes.nodeName[node] ?? -1] ?? '').toUpperCase()

  const isPage = (node: number) => ['HTML', 'BODY'].includes(nameOf(node))
  const filled = (at: number) =>
    !/^(?:transparent|rgba\(0, 0, 0, 0\)|)$/u.test(style(at, 'background-color')) ||
    !/^(?:none|)$/u.test(style(at, 'background-image'))

  const lines = textBoxes.layoutIndex.flatMap((at, index): Line[] => {
    const whole = strings[layout.text[at] ?? -1] ?? ''
    const start = textBoxes.start?.[index] ?? 0
    const text = whole.slice(start, start + (textBoxes.length?.[index] ?? whole.length))
    const size = Number.parseFloat(style(at, 'font-size'))

    if (!text.trim() || !size || !shown(at)) return []
    const family = (style(at, 'font-family').split(',')[0] ?? '')
      .replaceAll(/["']/gu, '')
      .trim()
      .toLowerCase()
    const bounds = box(textBoxes.bounds[index])
    const { ascent, descent } = METRICS[family] ?? { ascent: 0.8, descent: 0.2 }
    const around = [...upFrom(page, nodes.parentIndex[layout.nodeIndex[at]!] ?? -1)].flatMap(
      (node) => {
        const parent = layoutOf.get(node)

        return parent === undefined ? [] : [{ node, at: parent }]
      },
    )
    const block = around.find((each) => !style(each.at, 'display').startsWith('inline'))?.node ?? -1
    const behind = around.find((each) => !isPage(each.node) && filled(each.at))

    return [
      {
        ...bounds,
        text,
        size,
        family,
        block,
        ...(behind ? { backdrop: { node: behind.node, y: box(layout.bounds[behind.at]).y } } : {}),
        baseline: bounds.y + (bounds.height * ascent) / (ascent + descent),
      },
    ]
  })

  const withText = new Set<number>()

  for (const at of textBoxes.layoutIndex)
    for (const node of upFrom(page, layout.nodeIndex[at]!)) withText.add(node)
  const shapes = layout.nodeIndex.flatMap((node, at): Shape[] => {
    const painted =
      filled(at) ||
      Number.parseFloat(style(at, 'border-top-width')) > 0 ||
      Number.parseFloat(style(at, 'border-bottom-width')) > 0

    if (!painted || withText.has(node) || !shown(at)) return []
    const above = [...upFrom(page, node)]

    if (above.some((each) => nameOf(each) === 'SVG') || isPage(node)) return []
    const attributes = nodes.attributes?.[node] ?? []
    const kept = attributes.some(
      (name, place) => place % 2 === 0 && strings[name] === 'data-funcao',
    )

    return [{ ...box(layout.bounds[at]), node, kept }]
  })

  return { lines, shapes }
}
