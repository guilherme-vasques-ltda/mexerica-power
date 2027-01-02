// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type MobileSimulatorErrorCode =
  | 'xcode-missing'
  | 'sdk-missing'
  | 'emulator-missing'
  | 'unsupported-platform'
  | 'unsupported'
  | 'invalid-input'
  | 'device-not-found'
  | 'timeout'
  | 'failed'

export type MobileSimulatorDiagnosis = {
  ios: 'ready' | 'unsupported-platform' | 'xcode-missing'
  android: 'ready' | 'sdk-missing' | 'emulator-missing'
}

export type MobileSimulatorDeviceState =
  'booted' | 'shutdown' | 'device' | 'offline' | 'unauthorized'

export type MobileSimulatorDevice = {
  id: string
  platform: 'ios' | 'android'
  kind: 'simulator' | 'emulator' | 'physical' | 'avd'
  name: string
  runtime: string | null
  state: MobileSimulatorDeviceState
}

export type MobileSimulatorAppearance = 'light' | 'dark'
export type MobileSimulatorRotation = 'portrait' | 'landscape'

export type MobileSimulatorInput =
  | { type: 'tap'; x: number; y: number }
  | { type: 'text'; text: string }
  | { type: 'key'; key: 'back' | 'home' }
  | { type: 'rotate'; rotation: MobileSimulatorRotation }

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

export type MobileSimulatorResult<T = boolean> =
  { ok: true; value: T } | { ok: false; error: MobileSimulatorErrorCode }

export type MobileSimulatorRequests = {
  'mobile-simulator:diagnose': { input: null; result: MobileSimulatorDiagnosis }
  'mobile-simulator:list': { input: null; result: MobileSimulatorDevice[] }
  'mobile-simulator:boot': { input: { deviceId: string; ownerId: string }; result: boolean }
  'mobile-simulator:shutdown': {
    input: { deviceId: string; ownerId: string }
    result: boolean
  }
  'mobile-simulator:screenshot': {
    input: { deviceId: string }
    result: Uint8Array<ArrayBuffer>
  }
  'mobile-simulator:appearance': {
    input: { deviceId: string; appearance: MobileSimulatorAppearance }
    result: boolean
  }
  'mobile-simulator:input': {
    input: { deviceId: string; input: MobileSimulatorInput }
    result: boolean
  }
  'mobile-simulator:open-simulator': { input: { deviceId: string }; result: boolean }
  'mobile-simulator:release': { input: { ownerId: string }; result: boolean }
}

export type MobileSimulatorChannel = keyof MobileSimulatorRequests

export type WindowMobileSimulatorApi = {
  mobileSimulator<K extends MobileSimulatorChannel>(
    channel: K,
    teamId: string,
    input: MobileSimulatorRequests[K]['input'],
  ): Promise<MobileSimulatorResult<MobileSimulatorRequests[K]['result']>>
}
