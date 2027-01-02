// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as atlas from '../atlas'

import type {
  ContextChange,
  CreateInstructionInput,
  InstructionContextEdit,
  UpdateInstructionInput,
} from '../../src/types/instructions'

export const instructionsChannels = {
  'atlas:contextPolicy': (_e: unknown, teamId: string, change?: ContextChange) =>
    atlas.contextPolicy(teamId, change),
  'atlas:instructionContext': (_e: unknown, teamId: string) => atlas.instructionContext(teamId),
  'atlas:saveInstructionContext': (_e: unknown, teamId: string, input: InstructionContextEdit) =>
    atlas.saveInstructionContext(teamId, input),
  'atlas:listInstructions': (_e: unknown, teamId: string) => atlas.listInstructions(teamId),
  'atlas:createInstruction': (_e: unknown, teamId: string, input: CreateInstructionInput) =>
    atlas.createInstruction(teamId, input),
  'atlas:updateInstruction': (
    _e: unknown,
    teamId: string,
    instructionId: string,
    input: UpdateInstructionInput,
  ) => atlas.updateInstruction(teamId, instructionId, input),
  'atlas:deleteInstruction': (_e: unknown, teamId: string, instructionId: string) =>
    atlas.deleteInstruction(teamId, instructionId),
}
