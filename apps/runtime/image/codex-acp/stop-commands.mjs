// Codex interrupts a turn and leaves its running commands going until they end by themselves. Stop
// ends the ones that turn started; one left running by an earlier turn, like a local server, stays.
const mexericaTurnCommands = new Map()

export function mexericaNoteCommand({ method, params }) {
  if (method !== 'item/started' || params.item.type !== 'commandExecution') return
  const { threadId, turnId, item } = params

  if (mexericaTurnCommands.get(threadId)?.turnId !== turnId)
    mexericaTurnCommands.set(threadId, { turnId, commands: new Set() })
  mexericaTurnCommands.get(threadId).commands.add(item.id)
}

export async function mexericaStopCommands(codexClient, { threadId, turnId }) {
  const noted = mexericaTurnCommands.get(threadId)

  if (noted?.turnId !== turnId) return
  try {
    const { data } = await codexClient.sendRequest({
      method: 'thread/backgroundTerminals/list',
      params: { threadId, limit: 1000 },
    })

    for (const { itemId, processId } of data)
      if (noted.commands.has(itemId))
        await codexClient.sendRequest({
          method: 'thread/backgroundTerminals/terminate',
          params: { threadId, processId },
        })
  } catch (error) {
    // An older Codex has no such request: the turn is interrupted all the same.
    logger.error('Could not end the commands of the stopped turn', error)
  }
}

const NOTIFIED = '      const serverNotification = data;\n'
const INTERRUPTED = `    await this.codexClient.turnInterrupt({
      threadId: params.threadId,
      turnId: params.turnId
    });
`

export function patchCodexStopCommands(source) {
  for (const anchor of [NOTIFIED, INTERRUPTED])
    if (source.split(anchor).length !== 2)
      throw new Error('Expected one Codex notification reader and turn interrupt')

  return source
    .replace(NOTIFIED, `${NOTIFIED}      mexericaNoteCommand(serverNotification);\n`)
    .replace(
      INTERRUPTED,
      `${INTERRUPTED}    await mexericaStopCommands(this.codexClient, params);\n`,
    )
}
