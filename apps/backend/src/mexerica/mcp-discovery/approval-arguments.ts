import { readUniqueMcpMessages } from '@/mexerica/connection-policy-mcp'

import { protectedForms } from './protected-text'

export type DisplayableArgument = 'string' | 'number' | 'boolean'

const MAX_DISPLAY_BYTES = 4096
const MAX_ARGUMENT_DEPTH = 8
const MAX_ARGUMENT_VALUES = 128
const CONTROL_CHAR = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const SERVER_ONLY =
  /credential|password|passphrase|secret|token|auth|apikey|privatekey|cookie|bearer|pwd|session|^pin$/

function validScalar(value: unknown, type: DisplayableArgument | undefined) {
  if (type === 'string') return typeof value === 'string' && !CONTROL_CHAR.test(value)
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value)

  return type === 'boolean' && typeof value === 'boolean'
}

function safeText(value: string, hidden: readonly string[]) {
  const lower = value.toLowerCase()

  return (
    !CONTROL_CHAR.test(value) && !hidden.some((protectedValue) => lower.includes(protectedValue))
  )
}

function safeKey(key: string, hidden: readonly string[]) {
  return (
    safeText(key, hidden) &&
    !SERVER_ONLY.test(key.toLowerCase().replace(/[^a-z0-9]/gu, '')) &&
    !['__proto__', 'prototype', 'constructor'].includes(key)
  )
}

function ordinaryArguments(value: object, hidden: readonly string[]) {
  let count = 0

  const walk = (item: unknown, depth: number): boolean => {
    if (++count > MAX_ARGUMENT_VALUES || depth > MAX_ARGUMENT_DEPTH) return false
    if (typeof item === 'string') return safeText(item, hidden)
    if (typeof item === 'number')
      return Number.isFinite(item) && (!Number.isInteger(item) || Number.isSafeInteger(item))
    if (item === null || typeof item === 'boolean') return true
    if (Array.isArray(item)) return item.every((entry) => walk(entry, depth + 1))
    if (typeof item !== 'object') return false

    return Object.entries(item).every(
      ([key, entry]) => safeKey(key, hidden) && walk(entry, depth + 1),
    )
  }

  return walk(value, 0)
}

export function prepareApprovalArguments(
  raw: Uint8Array,
  visibleFields: ReadonlyMap<string, DisplayableArgument> | undefined,
  protectedValues: readonly string[] = [],
) {
  if (raw.byteLength > MAX_DISPLAY_BYTES) return
  const parsed = readUniqueMcpMessages(raw)
  const visible = parsed && !parsed.batch ? parsed.messages[0] : null
  const protectedText = protectedForms(protectedValues)

  if (!visible || typeof visible !== 'object') return
  const allowed = visibleFields
    ? Object.entries(visible).every(
        ([key, value]) =>
          safeKey(key, protectedText) &&
          validScalar(value, visibleFields.get(key)) &&
          (typeof value !== 'string' || safeText(value, protectedText)),
      )
    : ordinaryArguments(visible, protectedText)

  if (!allowed) return
  const body = JSON.stringify(visible)

  if (Buffer.byteLength(body) > MAX_DISPLAY_BYTES) return

  return { visible, body }
}
