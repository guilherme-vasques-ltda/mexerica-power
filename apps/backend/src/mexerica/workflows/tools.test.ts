import { describe, expect, test } from 'bun:test'

import { STAGE_REPORT_TOOL, START_TOOL, workflowToolModule } from './tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = { userId: 'u1', teamId: 't1', sessionId: 's1', locale: 'en' }

const names = (module: ReturnType<typeof workflowToolModule>) =>
  module.definitions.map((definition) => (definition as { name: string }).name)

describe('workflow tools', () => {
  test('declares report and start while Workflows are on', () => {
    expect(names(workflowToolModule(true))).toEqual([STAGE_REPORT_TOOL, START_TOOL])
    expect(Object.keys(workflowToolModule(true).handlers(ctx))).toEqual([
      STAGE_REPORT_TOOL,
      START_TOOL,
    ])
  })

  test('declares nothing while Workflows are off', () => {
    const module = workflowToolModule(false)

    expect(module.definitions).toHaveLength(0)
    expect(Object.keys(module.handlers(ctx))).toHaveLength(0)
  })
})
