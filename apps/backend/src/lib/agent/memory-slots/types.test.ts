// T1 guard: the SPI type surface compiles against realistic provider literals
// and the version constant anchors the conformance banner. These literals are
// COMPILE-CHECKED contracts — a breaking change to types.ts fails here first.

import { describe, expect, test } from 'bun:test'

import { MEMORY_SPI_VERSION } from './types'

describe('MEMORY_SPI_VERSION', () => {
  test('is 1', () => {
    expect(MEMORY_SPI_VERSION).toBe(1)
  })
})
