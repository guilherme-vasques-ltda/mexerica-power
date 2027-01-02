// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { call } from './client'

import type {
  ContextChange,
  ContextPolicy,
  CreateInstructionInput,
  InstructionContextEdit,
  InstructionContext,
  Instruction,
  InstructionListing,
  UpdateInstructionInput,
} from '../../src/types/instructions'

function path(teamId: string, instructionId?: string): string {
  const base = `/teams/${encodeURIComponent(teamId)}/instructions`

  return instructionId ? `${base}/${encodeURIComponent(instructionId)}` : base
}

export async function contextPolicy(teamId: string, change?: ContextChange) {
  let unsupported = false

  try {
    return await call<ContextPolicy>(change ? 'PUT' : 'GET', path(teamId, 'policy'), change, {
      retry: false,
      onHttpError: (status) => {
        unsupported = status === 404 || status === 405
      },
    })
  } catch (error) {
    if (!change && unsupported) return null
    throw error
  }
}

export async function instructionContext(teamId: string): Promise<InstructionContext[] | null> {
  let missing = false

  try {
    return await call<InstructionContext[]>('GET', path(teamId, 'context'), undefined, {
      onHttpError: (status) => {
        missing = status === 404 || status === 405
      },
    })
  } catch (error) {
    if (missing) return null
    throw error
  }
}

export function saveInstructionContext(teamId: string, input: InstructionContextEdit) {
  return call<{ text: string }>('PUT', path(teamId, 'context'), input, { retry: false })
}

export function listInstructions(teamId: string): Promise<InstructionListing> {
  return call<InstructionListing>('GET', path(teamId))
}

export function createInstruction(
  teamId: string,
  input: CreateInstructionInput,
): Promise<Instruction> {
  return call<Instruction>('POST', path(teamId), input, { retry: false })
}

export function updateInstruction(
  teamId: string,
  instructionId: string,
  input: UpdateInstructionInput,
): Promise<Instruction> {
  return call<Instruction>('PATCH', path(teamId, instructionId), input, { retry: false })
}

export async function deleteInstruction(teamId: string, instructionId: string): Promise<void> {
  await call('DELETE', path(teamId, instructionId), undefined, { retry: false })
}
