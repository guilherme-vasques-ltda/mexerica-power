// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MobileSimulatorFailure } from './errors.ts'

import type {
  MobileSimulatorAppearance,
  MobileSimulatorInput,
  MobileSimulatorRotation,
} from '../../../../src/mexerica/mobile-simulator/contract.ts'

export const udidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const adbSerialPattern = /^[A-Za-z0-9._:-]{1,64}$/
export const avdNamePattern = /^[A-Za-z0-9._-]{1,64}$/
export const ownerIdPattern = /^[A-Za-z0-9._:-]{1,128}$/
export const safeTextPattern = /^[A-Za-z0-9 .,@_-]{1,200}$/

const invalid = () => new MobileSimulatorFailure('invalid-input')

function requireString(value: unknown): string {
  if (typeof value !== 'string') throw invalid()

  return value
}

export function requireUdid(value: unknown): string {
  const text = requireString(value)

  if (!udidPattern.test(text)) throw invalid()

  return text
}

export function requireAdbSerial(value: unknown): string {
  const text = requireString(value)

  if (text.startsWith('-') || !adbSerialPattern.test(text)) throw invalid()

  return text
}

export function requireAvdName(value: unknown): string {
  const text = requireString(value)

  if (text.startsWith('-') || !avdNamePattern.test(text)) throw invalid()

  return text
}

export function requireOwnerId(value: unknown): string {
  const text = requireString(value)

  if (text.startsWith('-') || !ownerIdPattern.test(text)) throw invalid()

  return text
}

export type ParsedDeviceId =
  | { id: string; platform: 'ios'; value: string }
  | { id: string; platform: 'android'; value: string }
  | { id: string; platform: 'avd'; value: string }

export function parseDeviceId(value: unknown): ParsedDeviceId {
  const id = requireString(value)
  const colon = id.indexOf(':')

  if (colon <= 0) throw invalid()
  const prefix = id.slice(0, colon)
  const rest = id.slice(colon + 1)

  if (prefix === 'ios') return { id, platform: 'ios', value: requireUdid(rest) }
  if (prefix === 'android') return { id, platform: 'android', value: requireAdbSerial(rest) }
  if (prefix === 'avd') return { id, platform: 'avd', value: requireAvdName(rest) }
  throw invalid()
}

export function requireRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid()

  return value as Record<string, unknown>
}

export function requireCoordinate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10_000)
    throw invalid()

  return value
}

export function requireAppearance(value: unknown): MobileSimulatorAppearance {
  if (value !== 'light' && value !== 'dark') throw invalid()

  return value
}

export function requireRotation(value: unknown): MobileSimulatorRotation {
  if (value !== 'portrait' && value !== 'landscape') throw invalid()

  return value
}

export function requireText(value: unknown): string {
  const text = requireString(value)

  if (text.startsWith('-') || !safeTextPattern.test(text)) throw invalid()

  return text
}

export function encodeAdbText(value: unknown): string {
  return requireText(value).replaceAll(' ', '%s')
}

export function requireInput(value: unknown): MobileSimulatorInput {
  const record = requireRecord(value)
  const type = record.type

  if (type === 'tap')
    return { type, x: requireCoordinate(record.x), y: requireCoordinate(record.y) }
  if (type === 'text') return { type, text: requireText(record.text) }
  if (type === 'key') {
    if (record.key !== 'back' && record.key !== 'home') throw invalid()

    return { type, key: record.key }
  }
  if (type === 'rotate') return { type, rotation: requireRotation(record.rotation) }
  throw invalid()
}
