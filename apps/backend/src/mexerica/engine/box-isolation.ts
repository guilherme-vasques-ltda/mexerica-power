import { proofCommand, provisionCommand, unlockedCommand } from './box-isolation-scripts'

import type { BoxIsolationArtifacts } from './box-isolation-scripts'

export { HOST_BUS, HOST_SOCKET, HOST_UNIT, PI_UNIT, WORK_UNIT } from './box-isolation-policy'
export type { BoxIsolationArtifacts } from './box-isolation-scripts'

export type BoxIsolationStage =
  'provision' | 'enrollment' | 'offer' | 'restart' | 'resume' | 'update'
export type BoxIsolationExecutor = (command: string) => Promise<{ exitCode: number }>

export class BoxIsolationError extends Error {
  constructor(readonly stage: BoxIsolationStage) {
    super(`Box isolation was not confirmed (${stage}).`)
    this.name = 'BoxIsolationError'
  }
}

async function checked(
  execute: BoxIsolationExecutor,
  stage: BoxIsolationStage,
  command: string,
): Promise<void> {
  try {
    if ((await execute(command)).exitCode === 0) return
  } catch {
    throw new BoxIsolationError(stage)
  }
  throw new BoxIsolationError(stage)
}

/** Only the infrastructure provisioner may attest a freshly created, dedicated image. */
export function provisionBoxIsolation(
  execute: BoxIsolationExecutor,
  image: { fresh: unknown; artifacts: BoxIsolationArtifacts },
): Promise<void> {
  if (image.fresh !== true) throw new BoxIsolationError('provision')

  return checked(execute, 'provision', provisionCommand(image.artifacts))
}

/** Use trusted infrastructure exec, not worker output. Hold enrollment and offers until success. */
export function proveBoxIsolation(
  execute: BoxIsolationExecutor,
  stage: Exclude<BoxIsolationStage, 'provision'>,
  artifacts: BoxIsolationArtifacts,
): Promise<void> {
  return checked(execute, stage, proofCommand(artifacts, stage === 'offer'))
}

export function proveBoxUnlocked(execute: BoxIsolationExecutor) {
  return checked(execute, 'enrollment', unlockedCommand())
}
