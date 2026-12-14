import { useCallback } from 'react'

import { t } from '../../i18n'

import { cloneObjects } from './clipboard'
import { genId } from './helpers'

import type { Design, DesignPage } from '../schema'
import type { useDesignHistory } from './useDesignHistory'
import type { Dispatch, SetStateAction } from 'react'

type Args = {
  design: Design
  setDesign: Dispatch<SetStateAction<Design>>
  history: ReturnType<typeof useDesignHistory>
  pageId: string
  setPageId: (id: string) => void
}

/** Add, copy, rename and remove pages; the last page stays. */
export function useCanvasPages({ design, setDesign, history, pageId, setPageId }: Args) {
  const { record } = history
  const addPage = useCallback(() => {
    const id = genId()

    record()
    setDesign((d) => ({
      ...d,
      pages: [
        ...d.pages,
        { id, name: t('Page {page}', { page: d.pages.length + 1 }), objects: [], links: [] },
      ],
    }))
    setPageId(id)
  }, [record, setDesign, setPageId])

  const duplicatePage = useCallback(
    (id: string) => {
      const source = design.pages.find((p) => p.id === id)

      if (!source) return
      const copy = cloneObjects(source.objects, source.links, 0)
      const nextId = genId()

      record()
      setDesign((d) => {
        const at = d.pages.findIndex((p) => p.id === id)
        const pageCopy: DesignPage = { id: nextId, name: `${source.name} · ${t('Copy')}`, ...copy }

        return { ...d, pages: [...d.pages.slice(0, at + 1), pageCopy, ...d.pages.slice(at + 1)] }
      })
      setPageId(nextId)
    },
    [design.pages, record, setDesign, setPageId],
  )

  const deletePage = useCallback(
    (id: string) => {
      if (design.pages.length <= 1) return
      const remaining = design.pages.find((p) => p.id !== id)

      record()
      setDesign((d) => ({ ...d, pages: d.pages.filter((p) => p.id !== id) }))
      if (pageId === id && remaining) setPageId(remaining.id)
    },
    [design.pages, record, pageId, setDesign, setPageId],
  )

  const renamePage = useCallback(
    (id: string, name: string) => {
      record()
      setDesign((d) => ({ ...d, pages: d.pages.map((p) => (p.id === id ? { ...p, name } : p)) }))
    },
    [record, setDesign],
  )

  const movePage = (direction: number) => {
    const from = design.pages.findIndex((p) => p.id === pageId)
    const to = from + direction

    if (from < 0 || !design.pages[to]) return
    const ordered = design.pages.slice()

    ordered.splice(to, 0, ...ordered.splice(from, 1))
    record()
    setDesign((d) => ({ ...d, pages: ordered }))
  }

  return { addPage, duplicatePage, deletePage, renamePage, movePage }
}
