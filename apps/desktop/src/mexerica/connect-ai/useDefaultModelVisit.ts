import { useLayoutEffect, useState } from 'react'

import type { ModelScope } from '../../../shared/mexerica/team-default-model'

export type Visit = { scope: ModelScope; id: string; active: boolean }

export function useDefaultModelVisit(teamId: string, userId: string) {
  const [visit, setVisit] = useState<Visit | null>(null)
  const [generation, renew] = useState(0)

  useLayoutEffect(() => {
    if (!window.api?.onMexericaSharedTaskScope || !window.api.mexericaSharedTaskEpoch) return
    let closed = false
    let current: Visit | undefined
    const close = () => {
      closed = true
      if (current) current.active = false
    }
    const stop = window.api.onMexericaSharedTaskScope(() => {
      close()
      setVisit(null)
      renew((value) => value + 1)
    })

    void window.api.mexericaSharedTaskEpoch().then(
      (epoch) => {
        if (closed || epoch === null) return
        current = { scope: { teamId, userId, epoch }, id: crypto.randomUUID(), active: true }
        setVisit(current)
      },
      () => {
        if (!closed) setVisit(null)
      },
    )

    return () => {
      close()
      stop()
    }
  }, [teamId, userId, generation])

  return visit
}
