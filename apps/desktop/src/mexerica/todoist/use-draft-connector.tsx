import { useLayoutEffect, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'

import { TodoistDraftPanel } from './TodoistDraftPanel'
import { draftSpot } from './draft-spot'

import type { TodoistDraftDestination } from './draft-destination'
import type { TodoistDraftOffer } from './use-draft-offer'
import type { RefObject } from 'react'

const destinationKey = (scope?: TodoistDraftDestination) =>
  scope && JSON.stringify([scope.teamId, scope.userId, scope.channelId, scope.botId])

export function useDraftConnector(
  editorRef: RefObject<HTMLDivElement | null>,
  onEdited: () => void,
  scope?: TodoistDraftDestination,
) {
  const key = destinationKey(scope)
  const [open, setOpen] = useState<{
    key: string
    spot: NonNullable<ReturnType<typeof draftSpot>>
    accountKey?: string
  } | null>(null)

  if (open && open.key !== key) setOpen(null)
  const current = open?.key === key ? open : null

  useLayoutEffect(() => () => current?.spot.dispose(), [current])

  const valid = useStableCallback(() => Boolean(current?.spot.valid()))
  const close = useStableCallback(() => {
    current?.spot.restore()
    setOpen(null)
  })
  const apply = useStableCallback((text: string) => {
    if (!current?.spot.valid() || !current.spot.restore(text)) return false
    onEdited()
    setOpen(null)

    return true
  })

  function begin(option: TodoistDraftOffer, node: Text, offset: number, token: string) {
    const editor = editorRef.current

    if (!editor || !scope || !key || current) return
    const spot = draftSpot(editor, scope, node, offset - token.length, token)

    if (spot) setOpen({ key, spot, accountKey: option.accountKey })
  }

  return {
    begin,
    open: Boolean(current),
    panel: current && scope && (
      <TodoistDraftPanel
        key={current.key}
        scope={scope}
        initialAccountKey={current.accountKey}
        onClose={close}
        onApply={apply}
        draftCurrent={valid}
      />
    ),
  }
}
