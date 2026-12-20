// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MobileSimulatorFailure } from './errors.ts'
import { adbSerialPattern, avdNamePattern, udidPattern } from './validate.ts'

import type { MobileSimulatorDevice } from '../../../../src/mexerica/mobile-simulator/contract.ts'

export type IosSimulatorDevice = {
  udid: string
  name: string
  runtime: string
  state: 'booted' | 'shutdown'
}

export type AdbDevice = {
  serial: string
  state: 'device' | 'offline' | 'unauthorized'
  model: string
  kind: 'emulator' | 'physical'
}

const adbStates = new Set(['device', 'offline', 'unauthorized'])
const logLine = /^(?:INFO|WARNING|WARN|ERROR|emulator)\b/i

function runtimeName(key: string): string {
  const short = key.split('SimRuntime.').pop() ?? key
  const match = /^([A-Za-z]+)-(.+)$/.exec(short)

  if (!match) return short

  return `${match[1]} ${match[2].replaceAll('-', '.')}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseSimctlDevices(output: string): IosSimulatorDevice[] {
  let parsed: unknown

  try {
    parsed = JSON.parse(output)
  } catch {
    throw new MobileSimulatorFailure('failed', 'simctl returned invalid JSON')
  }
  if (!isRecord(parsed) || !isRecord(parsed.devices))
    throw new MobileSimulatorFailure('failed', 'simctl returned an unexpected shape')

  const result: IosSimulatorDevice[] = []

  for (const [runtimeKey, entries] of Object.entries(parsed.devices)) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      if (!isRecord(entry) || entry.isAvailable === false) continue
      const { udid, name, state } = entry

      if (typeof udid !== 'string' || !udidPattern.test(udid)) continue
      if (typeof name !== 'string' || name.length === 0) continue
      result.push({
        udid,
        name,
        runtime: runtimeName(runtimeKey),
        state: state === 'Booted' ? 'booted' : 'shutdown',
      })
    }
  }

  return result
}

export function parseAdbDevices(output: string): AdbDevice[] {
  const result: AdbDevice[] = []

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()

    if (!line || line.startsWith('*') || line === 'List of devices attached') continue
    const tokens = line.split(/\s+/)
    const [serial, state] = tokens

    if (!serial || !state || !adbSerialPattern.test(serial) || serial.startsWith('-')) continue
    if (!adbStates.has(state)) continue
    const props: Record<string, string> = {}

    for (const token of tokens.slice(2)) {
      const colon = token.indexOf(':')

      if (colon > 0) props[token.slice(0, colon)] = token.slice(colon + 1)
    }
    const model = props.model ? props.model.replaceAll('_', ' ') : serial

    result.push({
      serial,
      state: state as AdbDevice['state'],
      model,
      kind: serial.startsWith('emulator-') ? 'emulator' : 'physical',
    })
  }

  return result
}

export function parseAvdNames(output: string): string[] {
  const names = new Set<string>()

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()

    if (!line || line.startsWith('-') || logLine.test(line) || !avdNamePattern.test(line)) continue
    names.add(line)
  }

  return [...names]
}

export function toDevices(input: {
  ios: IosSimulatorDevice[]
  android: AdbDevice[]
  avds: string[]
}): MobileSimulatorDevice[] {
  return [
    ...input.ios.map((device) => ({
      id: `ios:${device.udid}`,
      platform: 'ios' as const,
      kind: 'simulator' as const,
      name: device.name,
      runtime: device.runtime,
      state: device.state,
    })),
    ...input.android.map((device) => ({
      id: `android:${device.serial}`,
      platform: 'android' as const,
      kind: device.kind,
      name: device.model,
      runtime: null,
      state: device.state,
    })),
    ...input.avds.map((name) => ({
      id: `avd:${name}`,
      platform: 'android' as const,
      kind: 'avd' as const,
      name,
      runtime: null,
      state: 'shutdown' as const,
    })),
  ]
}

export function parseWmSize(output: string): { width: number; height: number } | null {
  let physical: { width: number; height: number } | null = null
  let override: { width: number; height: number } | null = null

  for (const rawLine of output.split(/\r?\n/)) {
    const match = /^(Physical|Override) size:\s*(\d+)x(\d+)\s*$/.exec(rawLine.trim())

    if (!match) continue
    const width = Number(match[2])
    const height = Number(match[3])

    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) continue
    if (width <= 0 || height <= 0 || width > 100_000 || height > 100_000) continue
    if (match[1] === 'Override') override = { width, height }
    else physical = { width, height }
  }

  return override ?? physical
}
