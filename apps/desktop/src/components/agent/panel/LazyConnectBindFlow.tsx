// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Suspense,
  forwardRef,
  lazy,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'

import type { AddIntegrationKey } from '../../../views/AddIntegrationModal'
import type { BindMode } from '../../../views/cloud/connector-actions'
import type { TeamHomeBindFlowHandle } from '../../../views/cloud/team-home-bind-flow'

const TeamHomeBindFlow = lazy(() =>
  import('../../../views/cloud/team-home-bind-flow').then((m) => ({
    default: m.TeamHomeBindFlow,
  })),
)

export const LazyConnectBindFlow = forwardRef<
  TeamHomeBindFlowHandle,
  {
    teamId: string
    onChanged: () => void
    onDialogsClosed: () => void
  }
>(function LazyConnectBindFlow({ teamId, onChanged, onDialogsClosed }, ref) {
  const innerRef = useRef<TeamHomeBindFlowHandle | null>(null)
  const pendingRef = useRef<{ key: AddIntegrationKey; mode?: BindMode } | null>(null)
  const [mounted, setMounted] = useState(false)

  useImperativeHandle(ref, () => ({
    openIntegration(key, mode) {
      if (innerRef.current) {
        innerRef.current.openIntegration(key, mode)

        return
      }
      pendingRef.current = { key, mode }
      setMounted(true)
    },
  }))

  const attach = useCallback((handle: TeamHomeBindFlowHandle | null) => {
    innerRef.current = handle
    if (handle && pendingRef.current) {
      const next = pendingRef.current

      pendingRef.current = null
      handle.openIntegration(next.key, next.mode)
    }
  }, [])

  if (!mounted) return null

  return (
    <Suspense fallback={null}>
      <TeamHomeBindFlow
        ref={attach}
        teamId={teamId}
        addIntegrationOpen={false}
        onChanged={onChanged}
        onDialogsClosed={onDialogsClosed}
      />
    </Suspense>
  )
})
