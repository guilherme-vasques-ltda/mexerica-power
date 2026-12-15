export type LocalListener = {
  address: string
  port: number
  family: 'ipv4' | 'ipv6' | 'unknown'
  pid: number | null
  name: string | null
  ownership: 'managed' | 'external' | 'unknown'
  processId?: string
  terminalId?: string
  canTerminate: boolean
}

export type LocalPortsSnapshot = {
  revision: number
  capturedAt: number
  status: 'ok' | 'partial' | 'unavailable'
  listeners: LocalListener[]
}

export type AddressConflict = {
  port?: number
  address?: string
  detectedAt: number
  listeners: LocalListener[]
}

export type ThermalState = 'unknown' | 'nominal' | 'fair' | 'serious' | 'critical'
export type LocalProcessAction = 'pause' | 'resume' | 'terminate'
export type LocalProcessActionRequest = { processId: string; action: LocalProcessAction }

export type ProcessActionResult =
  | { ok: true }
  | {
      ok: false
      reason:
        | 'cancelled'
        | 'not-found'
        | 'not-owned'
        | 'stale-process'
        | 'unsupported'
        | 'permission-denied'
        | 'failed'
    }

export type LocalProcess = {
  name: string | null
  source: 'exec' | 'terminal'
  terminalId?: string
  processId?: string
  canPause: boolean
  canTerminate: boolean
}

export type PressureSnapshot = {
  thermal: ThermalState
  thermalNotice: number | null
  cpu: (LocalProcess & { cpu: number; notice: number; key: string })[]
}

export type LocalDiagnosticsState = {
  revision: number
  pressure: PressureSnapshot
  conflict: AddressConflict | null
  paused: (LocalProcess & { processId: string })[]
}

export type LocalDiagnosticsEvent = {
  type: 'pressure' | 'port-conflict' | 'ports-changed' | 'process-changed'
  state: LocalDiagnosticsState
}
