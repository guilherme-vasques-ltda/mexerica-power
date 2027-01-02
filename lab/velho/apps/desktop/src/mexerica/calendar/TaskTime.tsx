import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffectEvent, useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { errorCopy } from '../personal-tasks/errorCopy'
import { newOperation, request, taskScope } from '../personal-tasks/client'
import { ReservedTime } from '../personal-tasks/ReservedTime'

import { personalItemsKey, personalTasksQuery } from './personalClient'

import type { Block, BlockCommand, Item } from '../personal-tasks/contract'

/**
 * The time set aside for a task, changed from the Agenda; the grid is read again after each save.
 * While the last read failed, what is on screen may miss a saved change, so nothing else is saved.
 */
export function TaskTime({
  task,
  blocks,
  teamId,
  userId,
  zone,
}: {
  task: Item
  blocks: readonly Block[]
  teamId: string
  userId: string
  zone: string
}) {
  const reload = () => queryClient.invalidateQueries({ queryKey: personalItemsKey(teamId, userId) })
  // Only watches the read the calendar makes.
  const { isError: stale, isFetching } = useQuery(
    { ...personalTasksQuery(teamId, userId), enabled: false },
    queryClient,
  )
  const action = useRef<HTMLButtonElement>(null)
  /** The notice went away with the keyboard on its button. */
  const leftFocus = useRef(false)

  // After the commit that enables the action again: a disabled button takes no focus.
  useLayoutEffect(() => {
    if (!stale && leftFocus.current) action.current?.focus()
    leftFocus.current = false
  }, [stale])

  const save = useMutation(
    {
      mutationFn: (command: BlockCommand) =>
        request(taskScope(teamId, userId), { kind: 'apply', operation: newOperation(command) }),
      onSettled: reload,
    },
    queryClient,
  )

  return (
    <>
      <ReservedTime
        task={task}
        blocks={blocks}
        zone={zone}
        disabled={save.isPending || stale}
        actionRef={action}
        submit={async (command) => {
          const reply = await save.mutateAsync(command)

          if (!reply.ok) toast.error(t('The change could not be saved.'), detail(reply))

          return reply.ok
        }}
      />
      {stale && !save.isPending && (
        <StaleNotice
          reading={isFetching}
          onRetry={() => void reload()}
          onGone={(focused) => {
            leftFocus.current = focused
          }}
        />
      )}
    </>
  )
}

function StaleNotice({
  reading,
  onRetry,
  onGone,
}: {
  reading: boolean
  onRetry: () => void
  /** Called as it leaves the screen, with whether its button had the focus. */
  onGone: (focused: boolean) => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const gone = useEffectEvent(onGone)

  useLayoutEffect(() => {
    const element = button.current

    return () => gone(element !== null && element === document.activeElement)
  }, [])

  return (
    <div role="status" className="space-y-2 text-[13px] text-primary">
      <p>{t('This list may be out of date. Refresh it before saving.')}</p>
      <Button
        ref={button}
        type="button"
        size="sm"
        variant="secondary"
        disabled={reading}
        focusableWhenDisabled
        onClick={onRetry}
      >
        {t('Try again')}
      </Button>
    </div>
  )
}

function detail(reply: Parameters<typeof errorCopy>[0]) {
  const text = errorCopy(reply)

  return text === t('The change could not be saved.') ? undefined : text
}
