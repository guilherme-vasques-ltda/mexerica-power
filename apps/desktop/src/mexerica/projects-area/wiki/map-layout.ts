// The geometry of the Wiki map: chapters as segments of a wheel, pages on the rim and labels
// on both sides. Pure, so tests can prove that no label lands on another at any book size.
import { childrenOf } from './book.ts'

import type { WikiPage } from '../../../../shared/mexerica/project-wiki.ts'

export const LABEL_HEIGHT = 22
const GAP = 16
const MIN_WIDTH = 920
const MIN_HEIGHT = 420
const LABEL_GUTTER = 64

export type MapNode = {
  page: WikiPage
  level: number
  side: -1 | 1
  y: number
  px: number
  py: number
  angle: number
  chapter: WikiPage
  chapterIndex: number
}

export type MapSeg = {
  chapter: WikiPage
  chapterIndex: number
  side: -1 | 1
  a0: number
  a1: number
}

export type MapLayout = {
  W: number
  H: number
  rad: number
  cx: number
  cy: number
  nodes: MapNode[]
  segs: MapSeg[]
  /** Where labels on the left stop and labels on the right start. */
  lx: number
  rx: number
  rtl: boolean
}

type Row = { page: WikiPage; index: number; items: [WikiPage, number][] }

export function mapLayout(pages: WikiPage[], width: number, rtl = false): MapLayout {
  const chapters = childrenOf(pages, null)
  const rows: Row[] = chapters.map((chapter, index) => {
    const items: [WikiPage, number][] = [[chapter, 0]]
    const walk = (id: string, level: number) => {
      for (const child of childrenOf(pages, id)) {
        items.push([child, level])
        walk(child.id, level + 1)
      }
    }

    walk(chapter.id, 1)

    return { page: chapter, index, items }
  })
  const total = rows.reduce((sum, row) => sum + row.items.length + 0.7, 0)
  let acc = 0
  let cut = 0

  for (; cut < rows.length - 1 && acc + (rows[cut].items.length + 0.7) / 2 < total / 2; cut++)
    acc += rows[cut].items.length + 0.7
  const left = rows.slice(0, cut)
  const right = rows.slice(cut)
  const heightOf = (list: Row[]) =>
    list.reduce((sum, row) => sum + row.items.length * LABEL_HEIGHT, 0) + GAP * (list.length - 1)
  const W = Math.max(width, MIN_WIDTH)
  const H = Math.max(heightOf(left), heightOf(right), MIN_HEIGHT) + 24
  const rad = Math.min(250, (W - 560) / 2.35, (H - 20) / 2)
  const cx = W / 2
  const cy = H / 2
  const nodes: MapNode[] = []
  const segs: MapSeg[] = []

  const side = (s: -1 | 1, list: Row[]) => {
    const count = list.reduce((sum, row) => sum + row.items.length, 0)
    const add = Math.max(0, (rad * 1.8 - heightOf(list)) / (count || 1))
    let y = (H - heightOf(list) - add * count) / 2 + add / 2
    let i = 0

    for (const row of list) {
      const a0 = (i / count) * Math.PI

      for (const [page, level] of row.items) {
        const t = ((i + 0.5) / count) * Math.PI

        nodes.push({
          page,
          level,
          side: s,
          y: y + LABEL_HEIGHT / 2,
          px: cx + s * rad * Math.sin(t),
          py: cy - rad * Math.cos(t),
          angle: t,
          chapter: row.page,
          chapterIndex: row.index,
        })
        y += LABEL_HEIGHT + add
        i++
      }
      segs.push({
        chapter: row.page,
        chapterIndex: row.index,
        side: s,
        a0,
        a1: (i / count) * Math.PI,
      })
      y += GAP
    }
  }

  side(-1, left)
  side(1, right)

  if (rtl) {
    for (const node of nodes) {
      node.side = node.side === -1 ? 1 : -1
      node.px = 2 * cx - node.px
    }
    for (const seg of segs) seg.side = seg.side === -1 ? 1 : -1
  }

  return {
    W,
    H,
    rad,
    cx,
    cy,
    nodes,
    segs,
    lx: cx - rad - LABEL_GUTTER,
    rx: cx + rad + LABEL_GUTTER,
    rtl,
  }
}
