// My tasks on a computer other people can use: the server asks before each call, whatever the AI, and
// takes the yes the person already gave when the AI asked first, so one call never shows two cards.
import { ownsAlone } from '@/lib/agent/devices/box-access'
import {
  hasLocalRuntimePrefix,
  parseLocalRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { askBeforeRunning } from '@/lib/claude-code-preview/preview-tools/local-cua-approval'

import { isTaskTool, saidYes } from './task-yes'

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
  if (!isTaskTool(tool) || !(await usedByOthers(ctx))) return undefined
  if (await saidYes(ctx, tool, input)) return undefined

  return askBeforeRunning(ctx, tool, input)
}

/** The areas' tools as every conversation gets them. */
export const personalAreas = (
  ctx: PreviewToolContext,
  deps: Parameters<typeof personalAreasToolModule>[1] = {},
) => personalAreasToolModule(ctx, { ...deps, refusal: taskRefusal })
