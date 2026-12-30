// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// E2E_RETUNE: start a thread here, then change its model with update_thread (#3699).
const threadIdOf = (message) =>
  /threadId[\\"]*:[\\"]*([0-9a-f-]{36})/.exec(JSON.stringify(message))?.[1]

export async function retune({ call, step, log, sessionId, child }) {
  const threadId = threadIdOf(
    await step(sessionId, 'create_thread', {
      label: 'Start a thread here',
      title: 'E2E retune',
      prompt: `${child} E2E_DELIVERY:retune-child`,
    }),
  )

  const failure = ({ error, result }) => error ?? result?.isError ?? false
  let refused

  // A session answers no settings change while a turn of its runs, however long that takes here.
  for (let tries = 0; tries < 10; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 4_000))
    refused = failure(
      await call(sessionId, 'update_thread', {
        label: 'Change the thread’s model',
        threadId,
        model: 'fixture-small',
      }),
    )
    if (!refused) break
  }

  log({ sessionId, event: 'retuned', detail: JSON.stringify({ threadId, error: refused }) })
}
