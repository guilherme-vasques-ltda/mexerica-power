import { expect, test } from 'bun:test'

import {
  ANTIGRAVITY_DECLARATION_BUDGET,
  ANTIGRAVITY_NUPHOS_RESERVE,
  declarationBytes,
} from '@/lib/mcp/declaration-budget'

import { DISCOVERY_SURFACE, planDeclarationBudget } from './budget'

const server = (bytes: number, catalogable = true) => ({ bytes, catalogable })

const bridgeBytes = () =>
  declarationBytes(DISCOVERY_SURFACE.toolDefinitions, DISCOVERY_SURFACE.instructions)

test('pays no bridge bytes when all servers fit, even at the exact existing reserve', () => {
  const tools = [server(42), server(58)]

  const plan = planDeclarationBudget(ANTIGRAVITY_NUPHOS_RESERVE - 100, tools)

  expect(plan).toEqual({ eager: tools, overflow: [], bridge: false })
})

test('counts both bridge tools and instructions and keeps the existing core reserve at UTF-8 boundaries', () => {
  const size = bridgeBytes()
  const coreBytes = ANTIGRAVITY_NUPHOS_RESERVE - size - 80
  const instructions = 'é'.repeat(40)
  const exact = server(Buffer.byteLength(instructions))
  const tooLarge = server(ANTIGRAVITY_DECLARATION_BUDGET)
  const before = planDeclarationBudget(coreBytes, [exact, tooLarge])
  const after = planDeclarationBudget(coreBytes + 1, [exact, tooLarge])

  expect(DISCOVERY_SURFACE.toolDefinitions.map(({ name }) => name)).toEqual([
    'mcp_search',
    'mcp_call',
  ])
  expect(size).toBeLessThan(1024)
  expect(before).toEqual({ eager: [exact], overflow: [tooLarge], bridge: true })
  expect(after).toEqual({ eager: [], overflow: [exact, tooLarge], bridge: true })
  expect(coreBytes + exact.bytes + size).toBe(32 * 1024 - 512)
})

test('keeps eager servers if core leaves no room for the pair, or overflow offers no tools', () => {
  const tiny = server(10)
  const huge = server(32 * 1024)
  const noTools = server(32 * 1024, false)

  expect(planDeclarationBudget(ANTIGRAVITY_NUPHOS_RESERVE - 10, [tiny, huge])).toEqual({
    eager: [tiny],
    overflow: [huge],
    bridge: false,
  })
  expect(planDeclarationBudget(2000, [tiny, noTools])).toEqual({
    eager: [tiny],
    overflow: [noTools],
    bridge: false,
  })
})

test('only moves additional eager servers into the overflow when accounting for the bridge', () => {
  const first = server(999)
  const rejected = server(2)
  const last = server(1)
  const coreBytes = ANTIGRAVITY_NUPHOS_RESERVE - 1000

  const { eager, overflow, bridge } = planDeclarationBudget(coreBytes, [first, rejected, last])

  expect(bridge).toBe(true)
  expect(eager).toEqual([last])
  expect(overflow).toEqual([first, rejected])
})
