// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { atlasErrorInfo, buildAtlasError } from '../../atlas/error.ts'
import { handler } from '../../main/project-workspace-ipc.ts'
import { oidPattern, requireUuid } from '../../project-workspaces/paths.ts'
import { assertWorkspaceAvailable } from '../../project-workspaces/service.ts'
import { GithubGitError } from '../github-git/network.ts'

import { publishPreview, publishStep } from './publish.ts'

const running = new Map<string, AbortController>()
const STEPS = new Set(['commit', 'push', 'review'])

function plainError(error: unknown) {
  if (error instanceof GithubGitError) {
    return buildAtlasError(
      error.message,
      error.kind,
      error.files ? { files: error.files } : undefined,
    )
  }
  if (error instanceof Error && atlasErrorInfo(error).code) return error

  return buildAtlasError('Could not publish changes', 'unknown')
}

export const projectPublishChannels = {
  'project-workspaces:publish-preview': handler(
    'project-workspaces:publish-preview',
    async (ctx, input) => {
      try {
        return await publishPreview(
          { ...ctx, assertWorkspaceAvailable },
          requireUuid(input.id),
          ctx.account.signal,
        )
      } catch (error: unknown) {
        throw plainError(error)
      }
    },
  ),
  'project-workspaces:publish': handler('project-workspaces:publish', async (ctx, input) => {
    const id = requireUuid(input.id)

    if (
      !STEPS.has(input.step) ||
      (input.message !== undefined && typeof input.message !== 'string') ||
      (input.selection !== undefined &&
        (!input.selection ||
          !['staged', 'all', 'saved'].includes(input.selection.scope) ||
          typeof input.selection.token !== 'string' ||
          !/^[a-f0-9]{64}$/.test(input.selection.token))) ||
      (input.expectedHead !== undefined &&
        (typeof input.expectedHead !== 'string' || !oidPattern.test(input.expectedHead))) ||
      (input.expectedTarget !== undefined &&
        (typeof input.expectedTarget !== 'string' || input.expectedTarget.length > 140))
    )
      throw new Error('Invalid publish request')
    if (running.has(id)) throw new Error('Publish already running')
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, ctx.account.signal])

    running.set(id, controller)
    try {
      return await publishStep(
        { ...ctx, guard: ctx.guard, assertWorkspaceAvailable },
        input,
        signal,
      )
    } catch (error: unknown) {
      throw plainError(error)
    } finally {
      if (running.get(id) === controller) running.delete(id)
    }
  }),
  'project-workspaces:publish-cancel': handler('project-workspaces:publish-cancel', (_, input) => {
    const id = requireUuid(input.id)
    const controller = running.get(id)

    if (!controller) return false
    controller.abort()

    return true
  }),
}
