// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { MobileSimulatorErrorCode } from '../../../../src/mexerica/mobile-simulator/contract.ts'

export class MobileSimulatorFailure extends Error {
  readonly code: MobileSimulatorErrorCode
  readonly detail: string | undefined

  constructor(code: MobileSimulatorErrorCode, detail?: string) {
    super(code)
    this.name = 'MobileSimulatorFailure'
    this.code = code
    this.detail = detail
  }
}

export function failureCode(error: unknown): MobileSimulatorErrorCode {
  return error instanceof MobileSimulatorFailure ? error.code : 'failed'
}
