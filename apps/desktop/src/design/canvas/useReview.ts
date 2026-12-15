// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { teamRosterQuery } from '../../lib/query/team'
import { implementationRequest } from '../implementation'
import { isApproved, reviewRequest, sameStep } from '../review'

import type { Design, DesignFrame, DesignPage, ReviewAction } from '../schema'

export type ReviewProps = {
  design: Design
  page: DesignPage
  frame: DesignFrame
  close: () => void
  adopt?: (saved: Design) => void
  task?: (prompt: string, options?: { draftTask?: boolean }) => void
}

export function useReview({ design, page, frame, adopt, task, close }: ReviewProps) {
  const [version] = useState(design.updatedAt)

  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<'read' | 'edit' | 'task'>('read')
  const [text, setText] = useState('')
  const [criteria, setCriteria] = useState('')
  const [taskApproval, setTaskApproval] = useState<string>()
  const { teamId } = design
  const queryClient = useQueryClient()
  const key = queryKeys.visualDesign(teamId, design.id)
  const fresh = useQuery({
    queryKey: key,
    staleTime: 0,
    refetchInterval: 4000,
    retry: false,
    queryFn: async () => {
      const cached = queryClient.getQueryData<Design>(key)

      if (cached) {
        const stamp = await api.designsStamp(teamId, design.id)

        if (stamp.updatedAt === cached.updatedAt && stamp.reviewId === cached.reviewId)
          return cached
      }

      return api.designsGet(teamId, design.id)
    },
  })
  const local = fresh.data ?? design
  const role = useTeamRole(teamId)
  const members = useQuery(teamRosterQuery(teamId))
  const author = (id: string) => members.data?.find((m) => m.id === id)?.name ?? t('Team member')
  const review = local.reviews?.find((r) => r.pageId === page.id && r.frameId === frame.id)
  const approved = review?.approved
  const step = review?.step
  const mapId = step?.mapId ?? ''
  const map = useQuery({
    queryKey: queryKeys.visualMap(teamId, mapId),
    queryFn: () => api.archGetDiagram(teamId, mapId),
    enabled: Boolean(mapId),
    staleTime: 0,
    refetchInterval: 5000,
    retry: false,
  })
  const diagram = map.error ? undefined : map.data
  const changed = step !== undefined && !sameStep(diagram, step)
  const node = diagram?.nodes.find((n) => n.id === step?.nodeId)
  const current = isApproved(review, local.updatedAt, diagram)
  const taskReady = current && taskApproval === approved?.id
  const stale = version !== design.updatedAt || version !== local.updatedAt
  const writable =
    Boolean(fresh.data) &&
    !fresh.error &&
    Boolean(local.reviews) &&
    (role === 'EDITOR' || role === 'ADMINISTRATOR')

  function acceptEdit(saved: Design) {
    adopt?.(saved)
    queryClient.setQueryData(key, saved)
    void queryClient.invalidateQueries({ queryKey: queryKeys.visualDesigns(teamId) })
  }

  async function undo(saved: Design) {
    try {
      acceptEdit(
        await api.designsReplace(teamId, design.id, {
          updatedAt: saved.updatedAt,
          pages: local.pages,
        }),
      )
    } catch (error) {
      toast.apiError(t('Failed to save design'), error)
    }
  }

  async function save(next: DesignPage) {
    if (busy || !writable || version !== local.updatedAt) return
    setBusy(true)
    try {
      const latest = await api.designsReplace(teamId, design.id, {
        updatedAt: version,
        pages: local.pages.map((p) => (p.id === next.id ? next : p)),
      })

      acceptEdit(latest)
      toast.success(t('Saved'), frame.title, {
        action: { label: t('Undo'), onClick: () => void undo(latest) },
      })
      close()
    } catch (error) {
      toast.apiError(t('Failed to save design'), error)
    } finally {
      setBusy(false)
    }
  }

  async function send(action: ReviewAction) {
    if (busy || !writable || (action.kind === 'check' ? !taskReady : stale)) return
    setBusy(true)
    try {
      const latest = await api.designsReview(
        teamId,
        design.id,
        reviewRequest(local, page.id, frame.id, action),
      )

      if (action.kind === 'check' && review && task) {
        task(implementationRequest(latest, review, criteria), { draftTask: true })
        close()

        return
      }
      queryClient.setQueryData(key, latest)
      adopt?.(latest)
      if (action.kind === 'comment') setText('')
      void queryClient.invalidateQueries({ queryKey: queryKeys.visualDesigns(teamId) })
    } catch (error) {
      toast.apiError(t('Could not save this review. Reopen the screen and try again.'), error)
    } finally {
      setBusy(false)
    }
  }

  return {
    version,
    busy,
    mode,
    setMode,
    stale,
    taskReady,
    startTask: () => {
      setTaskApproval(approved?.id)
      setMode('task')
    },
    text,
    setText,
    criteria,
    setCriteria,
    author,
    review,
    approved,
    step,
    mapId,
    map,
    diagram,
    changed,
    node,
    current,
    writable,
    save,
    send,
    fresh,
  }
}
