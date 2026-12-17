// MEP-997: the machine keeps its own RAM limit next to its other host settings.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import {
  DEFAULT_MEMORY_LIMIT,
  parseMemoryLimit,
} from '../../../../src/mexerica/machine-memory/limit.ts'

import type { MemoryLimit } from '../../../../src/mexerica/machine-memory/limit.ts'

export const memoryLimitFile = (dir: string) => path.join(dir, 'memory-limit.json')

export function readMemoryLimit(dir: string): MemoryLimit {
  try {
    return (
      parseMemoryLimit(JSON.parse(readFileSync(memoryLimitFile(dir), 'utf8'))) ??
      DEFAULT_MEMORY_LIMIT
    )
  } catch {
    return DEFAULT_MEMORY_LIMIT
  }
}

export function writeMemoryLimit(dir: string, value: unknown): MemoryLimit {
  const next = parseMemoryLimit(value)

  if (!next) throw new Error('Invalid memory limit')
  mkdirSync(dir, { recursive: true })
  writeFileSync(memoryLimitFile(dir), JSON.stringify(next))

  return next
}
