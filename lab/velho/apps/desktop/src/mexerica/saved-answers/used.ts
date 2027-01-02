// The step a kept answer leaves in the conversation, read from the use_saved_answer result.
import { parseUsedSavedAnswer } from '../../../shared/mexerica/saved-answers.ts'
import { objectOf, payloadOf } from '../chat/tool-payload.ts'

import type { UsedSavedAnswer } from '../../../shared/mexerica/saved-answers.ts'
import type { Part } from '../../components/agent/panel/parts.ts'

const TOOL = /(?:^|__|: )use_saved_answer$/u

/** Claude hands a tool result over as its content blocks, OpenCode as text beside its own notes. */
function payload(output: unknown) {
  if (!Array.isArray(output)) {
    const value = payloadOf(output)

    return typeof value?.output === 'string' ? objectOf(value.output) : value
  }
  const block = output.length === 1 ? objectOf(output[0]) : undefined

  return block?.type === 'text' ? objectOf(block.text) : undefined
}

/** Anything this app cannot read in full stays a plain tool row. */
export function readUsedSavedAnswer(toolName: string, output: unknown): UsedSavedAnswer | null {
  if (!TOOL.test(toolName)) return null
  const value = payload(output)

  if (value?.status !== 'used_saved_answer') return null

  return parseUsedSavedAnswer(value.savedAnswer)
}

export function isUsedSavedAnswerPart(part: Part): boolean {
  return (
    part.type === 'tool' &&
    part.state === 'output-available' &&
    readUsedSavedAnswer(part.toolName, part.output) !== null
  )
}
