import { workspaceRequest } from './projectWorkspaceClient.ts'

import type { ProjectCommand, WorktreeRecord } from './contract.ts'

/** Only the one-shot command the person selected, pinned to the reviewed version. */
export async function prepareCommand(
  teamId: string,
  copy: WorktreeRecord,
  selected: Pick<ProjectCommand, 'id' | 'updatedAt'>,
  current: () => boolean,
) {
  const input = { projectId: copy.projectId, workspaceId: copy.id }
  const read = async () => {
    const { commands, cwd } = await workspaceRequest('project-commands:list', teamId, input)
    const command = commands.find((c) => c.id === selected.id)

    if (
      !current() ||
      cwd !== copy.workspacePath ||
      command?.updatedAt !== selected.updatedAt ||
      command.keepRunning ||
      command.autoStart
    )
      throw new Error('Project preparation changed')

    return command.run
  }
  const before = await read()

  if (before.state !== 'stopped') throw new Error('This copy already ran a preparation')
  if (
    !(await workspaceRequest('project-commands:start', teamId, {
      ...input,
      id: selected.id,
      expectedUpdatedAt: selected.updatedAt,
    }))
  )
    throw new Error('Could not start preparation')
  const until = Date.now() + 120000

  let running = true

  try {
    while (current() && Date.now() < until) {
      const run = await read()

      running = run.state === 'starting' || run.state === 'running'
      if (run.state === 'exited' && run.code === 0) return
      if (!running) break
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
    throw new Error('Preparation did not finish successfully')
  } finally {
    // A released copy can be reused immediately. Stop its preparation before detaching it.
    if (running)
      await workspaceRequest('project-commands:stop', teamId, { ...input, id: selected.id })
  }
}
