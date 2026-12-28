import { useEffect, useState } from 'react'

import { prepareCut } from './media/cut'
import { mediaFeedback } from './mediaFeedback'

import type { Cut } from './media/cut'
import type { Project } from './production'

export function useCut(project: Project, levels: ReadonlyMap<string, number>) {
  const [state, set] = useState<{
    project: Project
    levels: ReadonlyMap<string, number>
    cut?: Cut
  }>()

  useEffect(() => {
    let mounted = true
    let owned: Cut | undefined

    void prepareCut(project, levels).then(
      (cut) => {
        if (!mounted) {
          cut.dispose()

          return
        }
        owned = cut
        set({ project, levels, cut })
      },
      (err: unknown) => {
        if (!mounted) return
        set({ project, levels })
        mediaFeedback(err, project.plan)
      },
    )

    return () => {
      mounted = false
      owned?.dispose()
    }
  }, [project, levels])

  return state?.project === project && state.levels === levels ? state : undefined
}
