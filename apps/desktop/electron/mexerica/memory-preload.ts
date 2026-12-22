// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type { CenterCommand } from '../../src/mexerica/memory-center/contract'
import type { MethodProposalCommand } from '../../src/mexerica/method-proposal/contract'
import type { MethodCommand } from '../../src/mexerica/methods/contract'
import type { ProjectCommand, RecallMode } from '../../src/mexerica/project-memory/contract'

export const memoryPreloadApi = {
  memoryCenter: (teamId: string, cmd: CenterCommand) =>
    ipcRenderer.invoke('mexerica:memoryCenter', teamId, cmd),
  memoryMethods: (teamId: string, cmd: MethodCommand) =>
    ipcRenderer.invoke('mexerica:memoryMethods', teamId, cmd),
  methodProposals: (teamId: string, cmd: MethodProposalCommand) =>
    ipcRenderer.invoke('mexerica:methodProposals', teamId, cmd),
  projectMemory: (teamId: string, cmd: ProjectCommand) =>
    ipcRenderer.invoke('mexerica:projectMemory', teamId, cmd),
  personalRecall: (teamId: string, id: string, mode: RecallMode) =>
    ipcRenderer.invoke('mexerica:personalRecall', teamId, id, mode),
}
