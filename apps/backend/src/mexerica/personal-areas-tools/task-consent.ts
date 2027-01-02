// When My tasks asks first, decided by the server whatever the AI: every call on a computer other
// people can use, and every write of a person who chose to be asked or syncs them with Todoist. The
// yes already given when the AI asked first serves, so one call never shows two cards.
import { ownsAlone } from '@/lib/agent/devices/box-access'
import {
  hasLocalRuntimePrefix,
  parseLocalRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { askBeforeRunning } from '@/lib/claude-code-preview/preview-tools/local-cua-approval'

import { tasksAsk } from '../act-alone/task-edit'

import { isTaskTool, saidYes, writesTask } from './task-yes'

import { personalAreasToolModule } from '.'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** Whether the conversation runs on a computer that is someone else's, or that someone else can use. */
export async function usedByOthers(
  { runtimeId, userId }: Pick<PreviewToolContext, 'runtimeId' | 'userId'>,
  getDevice = getAgentDevice,
): Promise<boolean> {
  if (!runtimeId || !hasLocalRuntimePrefix(runtimeId)) return false
  const ref = parseLocalRuntimeId(runtimeId)

  if (ref?.userId !== userId) return true
  const device = await getDevice(ref.userId, ref.deviceId)

  return !device || !ownsAlone(device, userId)
}

/** Why this call of My tasks may not run, or undefined once it may. */
export async function taskRefusal(
  ctx: PreviewToolContext,
  tool: string,
  input: Record<string, unknown>,
): Promise<string | undefined> {
  if (!isTaskTool(tool)) return undefined
  const chosen = writesTask(tool) && (await tasksAsk(ctx))

  if (!chosen && !(await usedByOthers(ctx))) return undefined
  if (await saidYes(ctx, tool, input, !chosen)) return undefined

  return askBeforeRunning(ctx, tool, input, { chosen })
}

/** The areas' tools as every conversation gets them. */
export const personalAreas = (
  ctx: PreviewToolContext,
  deps: Parameters<typeof personalAreasToolModule>[1] = {},
) => personalAreasToolModule(ctx, { ...deps, refusal: taskRefusal })
