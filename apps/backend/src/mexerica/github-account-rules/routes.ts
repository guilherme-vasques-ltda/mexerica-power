// A member's GitHub account rules in one team (MEP-1351): GET reads them and PUT saves them.
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { ownPersonalCredentialOptions } from '@/lib/personal-credentials'
import { zv } from '@/lib/validate'

import { ruleStatus } from './resolve'
import { getGithubAccountRules, saveGithubAccountRules } from './store'

import type { GithubAccountRuleScope, GithubAccountRules } from './resolve'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/u
const REPO_NAME = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/u
const HEX24 = /^[0-9a-f]{24}$/iu

const exceptionSchema = z
  .object({
    scope: z.enum(['owner', 'repo']),
    target: z.string().min(1).max(200),
    connectionId: z.string().regex(HEX24),
  })
  .strict()

const rulesBody = z
  .object({
    enabled: z.boolean(),
    defaultConnectionId: z.string().regex(HEX24).nullable(),
    exceptions: z.array(exceptionSchema).max(50),
    revision: z.number().int().nonnegative(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>()

    value.exceptions.forEach((rule, index) => {
      if (!validTarget(rule.scope, rule.target)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['exceptions', index, 'target'],
          message: 'Invalid GitHub owner or repository',
        })
      }
      const key = `${rule.scope}:${rule.target.toLowerCase()}`

      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['exceptions', index, 'target'],
          message: 'Duplicate exception',
        })
      }
      seen.add(key)
    })
  })

export type GithubAccountRulesBody = z.infer<typeof rulesBody>

function validTarget(scope: GithubAccountRuleScope, target: string): boolean {
  if (scope === 'owner') return OWNER.test(target)
  const parts = target.split('/')

  return parts.length === 2 && OWNER.test(parts[0] ?? '') && REPO_NAME.test(parts[1] ?? '')
}

const requireRulesEnabled = createMiddleware<{ Variables: TeamAuthVariables }>(async (c, next) => {
  if (!config.mexericaGithubAccountRules.enabled) {
    throw new AppError(404, 'github_account_rules_disabled', 'GitHub account rules are not enabled')
  }
  if (c.get('cliToken') || c.get('agentRun')) {
    throw new AppError(403, 'forbidden', 'Only signed-in members can manage GitHub account rules')
  }
  c.header('Cache-Control', 'no-store')
  await next()
})

async function view(teamId: string, userId: string) {
  const rules = await getGithubAccountRules(teamId, userId)
  const accounts = (await ownPersonalCredentialOptions(userId, teamId))
    .filter((account) => account.provider === 'github')
    .map(({ id, login, status }) => ({ id, login, status }))
  const status = ruleStatus(
    rules,
    accounts.map((account) => ({ id: account.id, live: account.status === 'connected' })),
  )

  return { rules, accounts, status }
}

async function assertOwnAccounts(teamId: string, userId: string, input: GithubAccountRulesBody) {
  const owned = new Set(
    (await ownPersonalCredentialOptions(userId, teamId))
      .filter((account) => account.provider === 'github')
      .map((account) => account.id),
  )
  const named = [
    ...(input.defaultConnectionId ? [input.defaultConnectionId] : []),
    ...input.exceptions.map((rule) => rule.connectionId),
  ]

  if (named.some((id) => !owned.has(id.toLowerCase()))) {
    throw new AppError(
      400,
      'github_account_rules_unknown_account',
      'This GitHub account is not connected for you in this team',
    )
  }
}

const normalized = (input: GithubAccountRulesBody): GithubAccountRules => ({
  enabled: input.enabled,
  defaultConnectionId: input.defaultConnectionId?.toLowerCase() ?? null,
  exceptions: input.exceptions.map((rule) => ({
    scope: rule.scope,
    target: rule.target.toLowerCase(),
    connectionId: rule.connectionId.toLowerCase(),
  })),
})

export const githubAccountRulesRoutes = new Hono<{ Variables: TeamAuthVariables }>()

githubAccountRulesRoutes.use('*', requireRulesEnabled)
githubAccountRulesRoutes.get('/', async (c) => c.json(await view(c.get('teamId'), c.get('userId'))))
githubAccountRulesRoutes.put('/', zv('json', rulesBody), async (c) => {
  const teamId = c.get('teamId')
  const userId = c.get('userId')
  const input = c.req.valid('json')

  await assertOwnAccounts(teamId, userId, input)
  await saveGithubAccountRules(teamId, userId, {
    ...normalized(input),
    revision: input.revision,
  })

  return c.json(await view(teamId, userId))
})
