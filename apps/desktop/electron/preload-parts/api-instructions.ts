// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type {
  ContextChange,
  CreateInstructionInput,
  InstructionContextEdit,
  UpdateInstructionInput,
} from '../../src/types/instructions'

export const instructionsApi = {
  atlasContextPolicy: (teamId: string, change?: ContextChange) =>
    ipcRenderer.invoke('atlas:contextPolicy', teamId, change),
  atlasInstructionContext: (teamId: string) =>
    ipcRenderer.invoke('atlas:instructionContext', teamId),
  atlasSaveInstructionContext: (teamId: string, input: InstructionContextEdit) =>
    ipcRenderer.invoke('atlas:saveInstructionContext', teamId, input),
  atlasListInstructions: (teamId: string) => ipcRenderer.invoke('atlas:listInstructions', teamId),
  atlasCreateInstruction: (teamId: string, input: CreateInstructionInput) =>
    ipcRenderer.invoke('atlas:createInstruction', teamId, input),
  atlasUpdateInstruction: (teamId: string, instructionId: string, input: UpdateInstructionInput) =>
    ipcRenderer.invoke('atlas:updateInstruction', teamId, instructionId, input),
  atlasDeleteInstruction: (teamId: string, instructionId: string) =>
    ipcRenderer.invoke('atlas:deleteInstruction', teamId, instructionId),
}
