// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { stillCurrent } from '../account-request.ts'
import { t } from '../main/i18n.ts'
import { maskVaultValues } from '../mexerica/vault-masks.ts'
import { digest } from '../project-memory/sources-git.ts'
import { resolveShellEnv } from '../shell-env.ts'

import { activateOnce, commandsQuitting, observeAccount, processes } from './command-processes.ts'
import { commandDraft, Commands, resolveExecutable, sameInvocation } from './commands.ts'
import { isInside, safeFolder } from './paths.ts'
import { maintenance, projectScope, verifyRuntime, worktreesFor } from './service.ts'
import { JsonStore, object, Serial } from './store.ts'

import type {
  CommandContext,
  ProjectCommand,
} from '../../src/mexerica/project-workspaces/contract.ts'
import type { SignedIn } from '../account-request.ts'
import type { RunConfig } from './process-manager.ts'
import type { Circuit } from './restart-policy.ts'

const commandsLock = new Serial()

function circuitStore(filename: string) {
  return new JsonStore<{ version: 1; circuit: Circuit }>(
    filename,
    () => ({ version: 1, circuit: { attempts: [], open: false } }),
    (value): value is { version: 1; circuit: Circuit } =>
      object(value) &&
      value.version === 1 &&
      object(value.circuit) &&
      typeof value.circuit.open === 'boolean' &&
      Array.isArray(value.circuit.attempts) &&
      value.circuit.attempts.length <= 3 &&
      value.circuit.attempts.every(Number.isFinite),
  )
}

async function commandContext(account: SignedIn, teamId: string, input: CommandContext) {
  const scope = projectScope(account, teamId)
  const store = worktreesFor(account, teamId)
  const project = await store.project(input.projectId)
  const worktree = input.workspaceId === undefined ? null : store.get(input.workspaceId)

  if (worktree && (project.projectKey !== worktree.projectKey || !worktree.sessionId))
    throw new Error('Project command workspace is unavailable')
  const workspace = worktree ? await store.effective(worktree.id) : project.path

  const workspaceKey = worktree?.id ?? project.identity
  const commands = new Commands(
    path.join(store.directory, 'commands', `${project.projectKey}.json`),
  )

  stillCurrent(account)
  observeAccount(account, scope)

  return { scope, store, project, worktree, workspace, workspaceKey, commands }
}

function assertAvailable(workspace: string) {
  if (commandsQuitting() || [...maintenance].some((root) => isInside(root, workspace)))
    throw new Error('Project workspace is busy')
}

function runConfig(
  account: SignedIn,
  context: Awaited<ReturnType<typeof commandContext>>,
  command: ProjectCommand,
  teamId: string,
): RunConfig {
  const { scope, store, project, worktree, workspace, workspaceKey } = context
  const key = digest([scope, project.projectKey, workspaceKey, command.id].join('\0'))
  const circuit = circuitStore(path.join(store.directory, 'circuits', `${key}.json`))

  return {
    key,
    workspace,
    commandId: command.id,
    projectKey: project.projectKey,
    scope,
    keepRunning: command.keepRunning,
    load: () => circuit.read().circuit,
    save: (value) =>
      circuit.update((data) => {
        data.circuit = value
      }),
    prepare: async () => {
      assertAvailable(workspace)
      if (worktree) await verifyRuntime(account, teamId, worktree.runtimeId)
      const shellEnv = await resolveShellEnv()
      const inherited = shellEnv ?? process.env
      // Only inherit environment used for executable lookup and ordinary local tooling.
      const env: NodeJS.ProcessEnv = Object.fromEntries(
        Object.entries(inherited).filter(([name]) =>
          /^(?:PATH|HOME|USER|USERNAME|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|WINDIR|TMP|TEMP|TMPDIR|LANG|LC_\w+|TERM)$/i.test(
            name,
          ),
        ),
      )
      const roots = [project.git?.root ?? project.path, worktree?.worktreeRoot ?? workspace]
      const search = (env.PATH ?? env.Path ?? '')
        .split(path.delimiter)
        .filter((dir) => path.isAbsolute(dir))
      const canonical = await Promise.all(search.map((dir) => realpath(dir).catch(() => null)))

      env.PATH = canonical
        .filter((dir) => dir && !roots.some((root) => isInside(root, dir)))
        .join(path.delimiter)
      delete env.Path
      const executable = await resolveExecutable(command.executable, env)

      if (roots.some((root) => isInside(root, executable)))
        throw new Error('Project command executable must come from the trusted PATH')
      const currentProject = await store.project(project.id)
      const current = worktree ? await store.effective(worktree.id) : currentProject.path

      if (
        current !== workspace ||
        currentProject.projectKey !== project.projectKey ||
        (worktree && store.get(worktree.id).sessionId !== worktree.sessionId)
      )
        throw new Error('Project authorization changed')
      const cwd = await safeFolder(current, command.cwd)

      stillCurrent(account)
      assertAvailable(workspace)

      return { executable, cwd, args: command.args, env }
    },
  }
}

type CommandRequest =
  | { action: 'list' | 'activate' | 'revoke' }
  | { action: 'save'; id?: string; draft: unknown }
  | { action: 'delete' | 'start' | 'stop' | 'restart'; id: string }
  | { action: 'output'; id: string; cursor: number }

export async function projectCommands(
  account: SignedIn,
  teamId: string,
  input: CommandContext,
  request: CommandRequest,
  guard: () => void,
  confirm: (action: 'save' | 'auto' | 'delete' | 'revoke', detail: string) => Promise<boolean>,
) {
  const context = await commandContext(account, teamId, input)
  const { commands, project, scope, workspace, workspaceKey, worktree } = context
  const run = (command: ProjectCommand) => runConfig(account, context, command, teamId)

  guard()
  if (request.action === 'list')
    return {
      cwd: workspace,
      commands: commands
        .list()
        .map((command) => ({ ...command, run: processes.snapshot(run(command)) })),
    }
  if (request.action === 'output') {
    if (!Number.isSafeInteger(request.cursor) || request.cursor < 0)
      throw new Error('Invalid output cursor')

    return processes.output(run(commands.get(request.id)).key, request.cursor)
  }

  return commandsLock.run(scope + project.projectKey, async () => {
    guard()
    assertAvailable(workspace)
    switch (request.action) {
      case 'revoke': {
        if (!(await confirm('revoke', project.path))) return false
        guard()
        commands.revokeAuto()
        context.store.revokeProject(project.id)
        await processes.stopMatching(
          (item) => item.scope === scope && item.projectKey === project.projectKey,
          true,
        )

        return true
      }
      case 'activate': {
        const commandList = commands.list().filter((command) => command.autoStart)

        if (!commandList.length) return true
        if (!activateOnce(scope, workspaceKey)) return true
        if (worktree && !commands.autoAllowed(worktree.id)) {
          if (!(await confirm('auto', workspace))) return false
          guard()
          commands.allowAuto(worktree.id)
        }
        await Promise.all(
          commandList.map((command) => processes.start(run(command), 'auto', guard)),
        )

        return true
      }
      case 'save': {
        const draft = commandDraft(request.draft)

        if (maskVaultValues(JSON.stringify(draft)) !== JSON.stringify(draft))
          throw new Error('Project commands cannot store Vault values')
        const previous = request.id === undefined ? undefined : commands.get(request.id)
        const cwd = await safeFolder(workspace, draft.cwd)
        const autoStart = draft.autoStart ? t('Start automatically') : ''
        const changed = !previous || !sameInvocation(previous, draft)

        if (changed || (draft.autoStart && !previous?.autoStart)) {
          const details = [JSON.stringify([draft.executable, ...draft.args]), cwd, autoStart]

          if (!(await confirm('save', details.filter(Boolean).join('\n')))) return false
          guard()
        }
        if (previous && (changed || previous.keepRunning !== draft.keepRunning))
          await processes.stopMatching(
            (item) => item.scope === scope && item.commandId === previous.id,
          )
        guard()
        assertAvailable(workspace)
        commands.save(draft, previous)

        return true
      }
      case 'delete': {
        const command = commands.get(request.id)

        if (!(await confirm('delete', command.name))) return false
        guard()
        await processes.stopMatching(
          (item) => item.scope === scope && item.commandId === command.id,
          true,
        )
        guard()
        commands.delete(command.id)

        return true
      }
      case 'stop':
        await processes.stopKey(run(commands.get(request.id)).key)

        return true
      case 'start':
      case 'restart':
        await processes.start(
          run(commands.get(request.id)),
          request.action === 'restart' ? 'restart' : 'manual',
          guard,
        )

        return true
      case 'list':
      default:
        throw new Error('Unsupported project command')
    }
  })
}
