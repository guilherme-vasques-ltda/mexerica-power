// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  ContextChange,
  CreateInstructionInput,
  InstructionContextEdit,
  UpdateInstructionInput,
} from '../types/instructions'

export const instructionsApi = {
  atlasContextPolicy: (teamId: string, change?: ContextChange) =>
    window.api.atlasContextPolicy(teamId, change),
  atlasInstructionContext: (teamId: string) => window.api.atlasInstructionContext(teamId),
  atlasSaveInstructionContext: (teamId: string, input: InstructionContextEdit) =>
    window.api.atlasSaveInstructionContext(teamId, input),
  atlasListInstructions: (teamId: string) => window.api.atlasListInstructions(teamId),
  atlasCreateInstruction: (teamId: string, input: CreateInstructionInput) =>
    window.api.atlasCreateInstruction(teamId, input),
  atlasUpdateInstruction: (teamId: string, instructionId: string, input: UpdateInstructionInput) =>
    window.api.atlasUpdateInstruction(teamId, instructionId, input),
  atlasDeleteInstruction: (teamId: string, instructionId: string) =>
    window.api.atlasDeleteInstruction(teamId, instructionId),
}
