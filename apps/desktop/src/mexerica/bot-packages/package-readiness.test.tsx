import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { renderUi } from '../project-workspaces/ui-test-fixtures.tsx'

import type { PackageRequirementsSource } from '../project-workspaces/contract.ts'

const source: PackageRequirementsSource = { botId: 'bot', packageId: 'reviewer', revision: 4 }
const packageReply = {
  packageId: 'reviewer',
  revision: 4,
  requirements: [{ provider: 'gmail', required: true, reason: 'Read mail', state: 'ready' }],
}

test('checks the selected Bot belongs to the team and has current required access', async () => {
  const paths: string[] = []

  await renderUi(
    <div />,
    async () => {
      const { verifyPackageRequirements } = await import('./package-readiness.ts')

      assert.deepEqual(await verifyPackageRequirements('team-a', source), packageReply.requirements)
    },
    undefined,
    {
      mexericaBotPackagesRequest: async (_method: string, path: string) => {
        paths.push(path)

        return path.endsWith('/installed')
          ? { ok: true, body: { bots: [{ botId: 'bot', packageId: 'reviewer' }] } }
          : { ok: true, body: packageReply }
      },
    },
  )

  assert.deepEqual(paths, [
    '/agent/mexerica-bot-packages/teams/team-a/installed',
    '/agent/mexerica-bot-packages/bots/bot',
    '/agent/mexerica-bot-packages/teams/team-a/installed',
  ])
})

test('fails closed for unlinked Bots, missing required access or incomplete package data', async () => {
  const cases = [
    {
      installed: { bots: [] },
      body: packageReply,
      error: /Bot package changed/,
    },
    {
      installed: { bots: [{ botId: 'bot', packageId: 'reviewer' }] },
      body: { ...packageReply, requirements: [{ provider: 'gmail' }] },
      error: /Could not verify Bot package connections/,
    },
    {
      installed: { bots: [{ botId: 'bot', packageId: 'reviewer' }] },
      body: {
        ...packageReply,
        requirements: [{ ...packageReply.requirements[0], state: 'missing' }],
      },
      error: /not ready/,
    },
  ]

  for (const item of cases)
    await renderUi(
      <div />,
      async () => {
        const { verifyPackageRequirements } = await import('./package-readiness.ts')

        await assert.rejects(verifyPackageRequirements('team-a', source), item.error)
      },
      undefined,
      {
        mexericaBotPackagesRequest: async (_method: string, path: string) =>
          path.endsWith('/installed')
            ? { ok: true, body: item.installed }
            : { ok: true, body: item.body },
      },
    )
})
