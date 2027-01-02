import { taskCompletion } from '../../shared/mexerica/task-completion.ts'
import { agentAccount, callJson } from '../agent/http.ts'

import type { TaskCompletionRequest } from '../../shared/mexerica/task-completion.ts'

export const taskCompletionChannels = {
  'mexerica:taskCompletion': async (_event: unknown, input: TaskCompletionRequest) => {
    const account = await agentAccount()

    return taskCompletion(
      (method, path, body) => callJson(method, path, body, undefined, account),
      input,
    )
  },
}
