import { describe, expect, test } from 'bun:test'

import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import {
  NOT_APPROVED,
  commandApproval,
  gateComputerTools,
} from '@/mexerica/computer-access/command-approval'

import { classifyCommand, classifyToolCall } from './classify'
import { NAME_THE_BRANCH } from './outward'
import { SHOWN_COMMAND_CHARS, TOO_LONG } from './refusals'

import type { CommandApprovalDeps } from '@/mexerica/computer-access/command-approval'

usePlanFirst(noPlanFirst)

useReservedBoundary(noReservedBots)

const outwardOf = (command: string) => {
  const found = classifyCommand(command)

  return found.catastrophic ? 'catastrophic' : (found.outward ?? null)
}

describe('commands that send work out', () => {
  test.each([
    'git push origin main',
    'git -C repo push origin HEAD:main',
    'git push origin feature:refs/heads/master',
    'git push --all origin',
    'git push --tags',
    'git push origin v1.2.0',
    'cd app && git commit -am x && git push origin main',
    'bash -c "git push origin main"',
    'gh pr merge 12 --squash',
    'gh -R owner/repo pr merge 12 --auto',
    'gh api -X PUT repos/o/r/pulls/12/merge',
    'gh api --method=POST /repos/o/r/merges -f base=main -f head=x',
    "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
    'gh api -X PUT repos/o/r/contents/a.txt -f message=x -f content=eA==',
    'gh api -X PUT repos/o/r/contents/a.txt -f message=x -f content=eA== -f branch=main',
    'gh api -X PUT repos/o/r/contents/a.txt --input body.json',
    'gh api -X PUT "repos/$REPO/contents/a.txt" -f message="branch=x"',
    'gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc',
    'gh api -X PATCH repos/{owner}/{repo}/git/refs/heads/{branch} -f sha=abc',
    'gh api repos/o/r/git/refs -f ref=refs/heads/master -f sha=abc',
    'gh api repos/o/r/git/refs -f ref=refs/tags/v1 -f sha=abc',
    'curl -X PUT https://api.github.com/repos/o/r/pulls/12/merge',
    `curl -sXPUT https://api.github.com/repos/o/r/contents/a.txt -d '{"message":"x"}'`,
    'curl -X PUT https://api.github.com/repos/o/r/contents/a.txt -d @body.json',
    `curl -X PATCH "$API/repos/o/r/git/refs/heads/main" --json '{"sha":"abc"}'`,
    `curl https://api.github.com/repos/o/r/git/refs -d '{"ref":"refs/heads/main","sha":"abc"}'`,
    `curl https://api.github.com/graphql -d '{"query":"mutation { mergePullRequest }"}'`,
    'gh api -X GET -X PATCH repos/o/r/git/refs/heads/main -f sha=abc',
    'gh api -X PATCH -X GET repos/o/r/git/refs/heads/main -f sha=abc',
    'curl -4XPATCH https://api.github.com/repos/o/r/git/refs/heads/main',
    'wget --method=PATCH https://api.github.com/repos/o/r/git/refs/heads/main',
    `wget --post-data='{"ref":"refs/heads/main"}' https://api.github.com/repos/o/r/git/refs`,
    'git send-pack git@github.com:o/r.git HEAD:main',
    'git -c alias.up=push up origin main',
    'git -c user.name=x -c alias.up="push origin" UP main',
    "git -c alias.up='!git push origin main' up",
    'git -c alias.a=b -c alias.b=push a origin main',
    'glab mr merge 4',
    'gh release create v1',
    'gh workflow run deploy.yml',
    'npm publish --access public',
    'pnpm --filter web publish',
    'yarn workspace web npm publish',
    'cargo publish',
    'docker push me/app:latest',
    'docker buildx build --push -t me/app .',
    'vercel --prod',
    'vercel deploy --prod',
    'npx vercel@latest --prod',
    'pnpm dlx wrangler deploy',
    'npm run deploy',
    'terraform apply -auto-approve',
    'kubectl -n prod apply -f app.yaml',
  ])('%s asks', (command) => {
    const found = outwardOf(command)

    if (found === null || found === 'catastrophic') throw new Error(`read as ${String(found)}`)
    expect(found.reason).toBeTruthy()
    expect(found.advice).toBeUndefined()
  })

  test.each(['git push', 'git push -u origin HEAD', 'git push origin "$BRANCH"'])(
    '%s is told to name its branch',
    (command) => expect(outwardOf(command)).toMatchObject({ advice: NAME_THE_BRANCH }),
  )

  test('a card outranks the advice, in either order', () => {
    for (const command of ['git push && npm publish', 'npm publish && git push'])
      expect(outwardOf(command)).toEqual({ reason: 'publishes a version' })
  })

  test.each([
    'git push origin feature/login',
    'git push -u origin fix-main-menu',
    'git push --dry-run origin main',
    'git stash push -m main',
    'git commit -m "push to main"',
    'git merge main',
    'gh pr create --fill',
    'gh pr view 12',
    'gh api repos/o/r/pulls/12/merge',
    'gh api repos/o/r/pulls/12/comments -f body=hi',
    'gh api repos/o/r/contents/a.txt',
    'gh api -X PUT repos/o/r/contents/a.txt -f message=x -f content=eA== -f branch=feature',
    'gh api -X PATCH repos/o/r/git/refs/heads/feature -f sha=abc',
    'gh api repos/o/r/git/refs -f ref=refs/heads/feature -f sha=abc',
    'curl https://api.github.com/repos/o/r/contents/a.txt',
    'curl -H "X-GitHub-Api-Version: 2022-11-28" https://api.github.com/repos/o/r/git/refs/heads/main',
    `curl -X PUT https://api.github.com/repos/o/r/contents/a.txt -d '{"branch":"feature"}'`,
    `curl -X POST https://example.com/api/contents -d '{"a":1}'`,
    'wget https://api.github.com/repos/o/r/contents/a.txt',
    'wget --method=PATCH https://api.github.com/repos/o/r/git/refs/heads/feature',
    'git --config-env=user.name=NAME commit -m x',
    'git --config-env=alias.up=UP status',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0=x git commit -m x',
    'git send-pack git@github.com:o/r.git feature',
    'git -c alias.up=push up origin feature',
    'git -c alias.st=status st',
    'git -c user.name=x commit -m main',
    'npm publish --dry-run',
    'npm run build',
    'npm install deploy',
    'bun test deploy',
    'docker build -t app .',
    'vercel',
    'terraform plan',
    'kubectl get pods',
    'echo npm publish',
  ])('%s stays as it was', (command) => expect(outwardOf(command)).toBeNull())

  test('a destructive command stays destructive', () => {
    expect(outwardOf('git push --force origin main')).toBe('catastrophic')
    expect(outwardOf('npm publish && git push --force')).toBe('catastrophic')
  })

  test.each([
    'git --config-env=alias.up=UP up origin main',
    'git --config-env alias.up=UP up origin main',
    'git -c alias.up="$UP" up origin main',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.up GIT_CONFIG_VALUE_0=push git up origin main',
    'export GIT_CONFIG_KEY_0=alias.up',
    'export GIT_CONFIG_KEY_0="$KEY"',
  ])('%s cannot be read, so it asks', (command) => expect(outwardOf(command)).toBe('catastrophic'))

  test('a command too long for its card is refused only where it would be asked', () => {
    const long = `npm publish # ${'x'.repeat(SHOWN_COMMAND_CHARS)}`

    expect(classifyCommand(long)).toEqual({
      catastrophic: false,
      outward: { reason: 'publishes a version', advice: TOO_LONG(long.length) },
    })
  })

  test('opening a Vault item counts', () => {
    expect(classifyToolCall('vault_get', { owner: 'a', item: 'b' })).toMatchObject({
      outward: { reason: 'opens a Vault item' },
    })
  })
})

const mac = { deviceId: 'mac', label: 'Mac mini', ownerUserId: 'owner' }

type Case = {
  human?: boolean
  delegated?: boolean
  lookupFails?: boolean
  answer?: 'approved' | 'rejected'
}

describe('the computer tools', () => {
  async function run(command: string, over: Case = {}, tool = 'local_exec') {
    const asked: string[] = []
    const deps: CommandApprovalDeps = {
      bypass: async () => true,
      ask: async (_ctx, card) => {
        asked.push(card.line)

        return over.answer ?? 'rejected'
      },
      delegated: async () => {
        if (over.lookupFails) throw new Error('no database')

        return over.delegated ?? true
      },
      ownerBotChat: async () => null,
    }
    const tools = gateComputerTools(
      { [tool]: { execute: async () => 'ran' } },
      () => [mac],
      commandApproval(
        {
          userId: 'owner',
          teamId: 't1',
          sessionId: 's1',
          origin: 'user',
          human: over.human ?? false,
        },
        'codex',
        deps,
      ),
    )
    const result = await (
      tools[tool] as { execute: (input: unknown, options: unknown) => Promise<unknown> }
    ).execute(tool === 'vault_get' ? { owner: 'me', item: 'key' } : { command }, {})

    return { result, asked }
  }

  test('a delegated Task asks even with Full Access, and a no runs nothing', async () => {
    expect(await run('gh pr merge 3')).toEqual({
      result: { error: NOT_APPROVED },
      asked: ['Allow on Mac mini: gh pr merge 3'],
    })
    expect((await run('gh pr merge 3', { answer: 'approved' })).result).toBe('ran')
    expect((await run('', {}, 'vault_get')).asked).toHaveLength(1)
  })

  test('a turn a person typed and a conversation nobody delegated keep Full Access', async () => {
    for (const over of [{ human: true }, { delegated: false }])
      expect(await run('git push origin main', over)).toEqual({ result: 'ran', asked: [] })
  })

  test('ordinary work in a Task shows no card', async () => {
    expect(await run('git push origin feature')).toEqual({ result: 'ran', asked: [] })
  })

  test('a push that names no branch is sent back without a card', async () => {
    expect(await run('git push')).toEqual({ result: { error: NAME_THE_BRANCH }, asked: [] })
  })

  test('a lookup that fails asks', async () => {
    expect((await run('npm publish', { lookupFails: true })).asked).toHaveLength(1)
  })
})

describe('the agents that ask before each call', () => {
  async function ask(command: string, over: { headless?: boolean; delegated?: boolean } = {}) {
    const waits: string[] = []
    const tools: Record<string, unknown>[] = []
    const { outcome } = await handleOpenAbPermissionRequest(
      {
        userId: 'owner-1',
        conversationId: 'task-1',
        request: {
          sessionId: 'openab-session',
          toolCall: {
            toolCallId: 'call-1',
            title: command,
            kind: 'execute',
            rawInput: { command },
          },
          options: [
            { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
            { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
          ],
        },
        emit: () => undefined,
        handleTool: (update) => tools.push(update),
        ...(over.headless === false
          ? {}
          : { run: { deadlineAt: 1, trace: { route: 'agent.thread' } } }),
      },
      {
        getSessionBypass: async () => true,
        delegated: async () => over.delegated ?? true,
        hasPendingMessages: async () => false,
        registerWait: async (wait) => {
          waits.push(wait.ref)

          return { ...wait, createdAt: 1, waitId: 'wait-1' }
        },
        awaitDecision: async () => ({
          timedOut: false as const,
          decision: { payload: { decision: 'denied' }, resolvedAt: 2 },
        }),
      },
    )

    return { waits, tools, chosen: 'optionId' in outcome ? outcome.optionId : null }
  }

  test('a delegated Task asks even with Full Access', async () => {
    expect(await ask('npm publish')).toMatchObject({ waits: ['call-1'], chosen: 'reject-once' })
  })

  test('a watched turn, another conversation and ordinary work do not', async () => {
    expect(await ask('npm publish', { headless: false })).toMatchObject({ waits: [] })
    expect(await ask('npm publish', { delegated: false })).toMatchObject({ waits: [] })
    expect(await ask('git push origin feature')).toMatchObject({ waits: [], chosen: 'allow-once' })
  })

  test('a push that names no branch is sent back without a card', async () => {
    const { waits, tools, chosen } = await ask('git push')

    expect({ waits, chosen }).toEqual({ waits: [], chosen: 'reject-once' })
    expect(tools.at(-1)).toMatchObject({ status: 'failed', contentText: NAME_THE_BRANCH })
  })
})
