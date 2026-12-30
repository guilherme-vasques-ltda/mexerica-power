// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A Bot whose agent host restarts while it answers a post in its chat (#4061).
import assert from 'node:assert/strict'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { agentLog } from './agent-log.ts'
import { poster } from './channel-helpers.ts'
import { inDatabase } from './database.ts'
import { artifacts, until } from './processes.ts'
import { transcriptPost } from './ui.ts'

import type { Scenario } from './ui.ts'

export const channelRestartScenarios: Scenario[] = [
  {
    name: 'a Bot on a local computer records an interrupted reply and answers a new post after restart',
    run: async (page, stack) => {
      const channelId = agentLog(stack).find((entry) => entry.event === 'channel')?.detail ?? ''
      const post = poster(stack)
      const release = join(artifacts, 'release')
      const woken = () => agentLog(stack).filter((entry) => entry.event === 'channel').length
      const attempts = () =>
        agentLog(stack).filter(
          (entry) => entry.event === 'start' && entry.marker === 'E2E_DELIVERY:hold-restarted',
        )
      const linesAfter = (since: string): string[] =>
        JSON.parse(
          inDatabase(
            stack.mongoUri,
            `const row = await db.collection('agent_conversations').findOne({ sessionId: process.argv[2] })
            console.log(JSON.stringify((row?.timelineEvents ?? []).filter((e) => e.kind === 'agent_reply_failed' && e.at.toISOString() > process.argv[3]).map((e) => e.reason)))`,
            channelId,
            since,
          ),
        )

      rmSync(release, { force: true })
      const since = new Date().toISOString()
      const before = woken()

      await post('Hold on E2E_DELIVERY:hold-restarted')
      // The Bot is answering, and waits: its host restarts under that turn.
      await until(
        'the Bot to start answering',
        async () => woken() > before && attempts().length > 0,
      )
      assert.equal(attempts()[0]?.agent, 'first', 'the Bot must run on the host being restarted')
      await stack.restartAgentHost()
      writeFileSync(release, '')
      await until(
        'one offline reply failure',
        async () => linesAfter(since).join(',') === 'offline',
      )
      await post('New request E2E_DELIVERY:after-restart')
      const answer = transcriptPost(page, 'POSTED E2E_DELIVERY:after-restart')

      await answer.waitFor({ timeout: 60_000 })
      await until(
        'no reply failure remains after the new answer',
        async () => !linesAfter(since).length,
      )
      assert.equal(attempts().length, 1, 'the interrupted post must not be replayed')
      await answer.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${artifacts}/bot-restart-answered-light.png` })
    },
  },
]
