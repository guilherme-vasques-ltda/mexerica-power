import { useLayoutEffect, useRef, useState } from 'react'

import { captureWorkPosition, restoreWorkPosition, useWorkListMemory } from './work-list-memory'

import type { RefObject } from 'react'
import type { WorkListState } from './work-list-memory'

export function useWorkListPosition(
  view: RefObject<HTMLDivElement | null>,
  teamId: string,
  projectId: string,
  visible: boolean,
  settled: boolean,
  searching: boolean,
) {
  const memory = useWorkListMemory()
  const [saved] = useState(() => memory?.read(teamId, projectId))
  const pending = useRef(saved?.position)
  const write = (patch: Partial<WorkListState>) => memory?.write(teamId, projectId, patch)

  const capture = () => {
    if (visible && !pending.current && !searching && view.current?.clientHeight)
      write({ position: captureWorkPosition(view.current) })
  }
  const interrupt = () => {
    if (!pending.current) return
    pending.current = undefined
    capture()
  }

  useLayoutEffect(() => {
    const node = view.current

    if (!visible || !node) return
    const restore = () => {
      if (pending.current && restoreWorkPosition(node, pending.current, settled))
        pending.current = undefined
      if (!pending.current && !searching && node.clientHeight)
        memory?.write(teamId, projectId, { position: captureWorkPosition(node) })
    }

    restore()
    if (!pending.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(restore)

    observer.observe(node)

    return () => observer.disconnect()
  })

  return { saved, write, capture, interrupt }
}
