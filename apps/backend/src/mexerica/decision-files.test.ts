import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { mexericaDecisionFilesConfig } from '@/config/mexerica-decision-files'
import { createUserDecisionTools } from '@/lib/agent/tools-skilled/decision-tools'

import { decisionFiles } from './decision-files'

import type { z } from 'zod'

const saved = config.mexericaDecisionFiles.enabled

afterEach(() => {
  config.mexericaDecisionFiles.enabled = saved
})

type DecisionTool = { description: string; inputSchema: z.ZodType }

const decisionTool = () =>
  createUserDecisionTools({ agentOrigin: 'user', onExplicitUserDecision: () => {} })
    .request_user_decision as DecisionTool

const card = { label: 'Pick', category: 'preference', question: 'Ship it?', body: 'The build.' }

test('files on an agent question are off unless the server turns them on', () => {
  const env = process.env.MEXERICA_DECISION_FILES

  try {
    delete process.env.MEXERICA_DECISION_FILES
    expect(mexericaDecisionFilesConfig().enabled).toBe(false)
  } finally {
    if (env !== undefined) process.env.MEXERICA_DECISION_FILES = env
  }
})

test('while off, a question is published without its files', () => {
  config.mexericaDecisionFiles.enabled = false
  expect(decisionFiles(['group-1'])).toBeUndefined()
  config.mexericaDecisionFiles.enabled = true
  expect(decisionFiles(['group-1'])).toEqual(['group-1'])
})

test('while off, the tool neither offers nor accepts files', () => {
  config.mexericaDecisionFiles.enabled = false
  const off = decisionTool()

  expect(off.description).not.toContain('`files`')
  expect(off.inputSchema.safeParse(card).success).toBe(true)
  expect(off.inputSchema.safeParse({ ...card, files: ['group-1'] }).success).toBe(false)

  config.mexericaDecisionFiles.enabled = true
  const on = decisionTool()

  expect(on.description).toContain('`files`')
  expect(on.inputSchema.safeParse({ ...card, files: ['group-1'] }).success).toBe(true)
})

test('while off, a secret card for the Vault refuses files too', () => {
  config.mexericaDecisionFiles.enabled = false
  const secret = {
    label: 'Key',
    category: 'credential',
    question: 'Your key?',
    secretName: 'BOAT_API_KEY',
  }
  const schema = decisionTool().inputSchema

  expect(schema.safeParse(secret).success).toBe(true)
  expect(schema.safeParse({ ...secret, files: ['group-1'] }).success).toBe(false)
})
