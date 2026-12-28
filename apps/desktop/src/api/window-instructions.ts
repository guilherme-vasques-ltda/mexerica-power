// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  ContextChange,
  ContextPolicy,
  CreateInstructionInput,
  InstructionContextEdit,
  InstructionContext,
  Instruction,
  InstructionListing,
  UpdateInstructionInput,
} from '../types/instructions'

export type WindowInstructionsApi = {
  atlasContextPolicy(teamId: string, change?: ContextChange): Promise<ContextPolicy | null>
  atlasInstructionContext(teamId: string): Promise<InstructionContext[] | null>
  atlasSaveInstructionContext(
    teamId: string,
    input: InstructionContextEdit,
  ): Promise<{ text: string }>
  atlasListInstructions(teamId: string): Promise<InstructionListing>
  atlasCreateInstruction(teamId: string, input: CreateInstructionInput): Promise<Instruction>
  atlasUpdateInstruction(
    teamId: string,
    instructionId: string,
    input: UpdateInstructionInput,
  ): Promise<Instruction>
  atlasDeleteInstruction(teamId: string, instructionId: string): Promise<void>
}
