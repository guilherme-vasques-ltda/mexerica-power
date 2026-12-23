import { useMutation } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { errorCopy } from '../personal-tasks/errorCopy'
import { newOperation, request, taskScope } from '../personal-tasks/client'
import { ReservedTime } from '../personal-tasks/ReservedTime'

import { personalItemsKey } from './personalClient'

import type { Block, BlockCommand, Item } from '../personal-tasks/contract'

/** The time set aside for a task, changed from the Agenda; the grid is read again after each save. */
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
  const save = useMutation(
    {
      mutationFn: (command: BlockCommand) =>
        request(taskScope(teamId, userId), { kind: 'apply', operation: newOperation(command) }),
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: personalItemsKey(teamId, userId) }),
    },
    queryClient,
  )

  return (
    <ReservedTime
      task={task}
      blocks={blocks}
      zone={zone}
      disabled={save.isPending}
      submit={async (command) => {
        const reply = await save.mutateAsync(command)

        if (!reply.ok) toast.error(t('The change could not be saved.'), detail(reply))

        return reply.ok
      }}
    />
  )
}

function detail(reply: Parameters<typeof errorCopy>[0]) {
  const text = errorCopy(reply)

  return text === t('The change could not be saved.') ? undefined : text
}
