// The member's own Personal Credentials in the composer's selector (#3743).
import { agentLog } from './agent-log.ts'
import { client, must } from './binding-access-scenarios.ts'
import { inDatabase } from './database.ts'
import { askOverMcp, mcp, prompt } from './mcp-scenarios.ts'
import { artifacts, until } from './processes.ts'
import { newTask, send } from './ui.ts'

import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

/** The newest conversation's own Personal Credential selection, as the turn's listing reads it. */
const selected = (stack: Stack, userId: string) =>
  inDatabase(
    stack.mongoUri,
    `const conversation = await db.collection('agent_conversations')
      .find({ userId: process.argv[2] }).sort({ updatedAt: -1 }).limit(1).next()
    console.log(JSON.stringify(conversation?.credentialAccess?.personalCredentialIds ?? null))`,
    userId,
  )

/** All lists nothing: turning it off shows the rows, each still ticked. */
async function showRows(page: Page) {
  const all = page.getByRole('menu').getByRole('switch')

  await all.waitFor()
  if ((await all.getAttribute('aria-checked')) === 'true') await all.click()
}

/** What the Google Calendar handout answered the turn marked `marker`, once it has. */
async function handout(stack: Stack, marker: string): Promise<{ status: number; code?: string }> {
  const answered = () =>
    agentLog(stack).find((entry) => entry.event === 'personal-token' && entry.marker === marker)

  await until(`the ${marker} turn to ask for its Google Calendar token`, async () =>
    Boolean(answered()),
  )

  return answered()!.result as { status: number; code?: string }
}

const NOT_SELECTED = 'personal_credential_not_selected'
const DIRECT_OAUTH_DISABLED = 'google_direct_oauth_disabled'

export const personalCredentialScenarios: Scenario[] = [
  {
    // #3743: Google Personal Credentials were never offered, could not be unticked, and ignored
    // the selection. They now follow the connector rule: ticked in a new chat, refused by a list
    // without them, and kept by a conversation that never stored a list.
    name: 'a Google Personal Credential follows the connector rule: default, unticked, and no list',
    // Selection is checked before the local stack's disabled direct Google OAuth.
    expected:
      /"event":"http\.request",[^}]*"method":"GET","path":"\/teams\/[a-f0-9]{24}\/personal-credentials\/google-calendar\/token","status":(?:403,"error_code":"personal_credential_not_selected"|409,"error_code":"google_direct_oauth_disabled")"/,
    run: async (page, stack) => {
      const owner = client(stack.apiUrl, stack.token)
      const me = (await owner('GET', '/auth/me')).body as { user?: { id: string }; id?: string }
      const userId = me.user?.id ?? me.id ?? ''
      const login = 'e2e-calendar@example.com'
      let triggerId = ''

      // The Google OAuth consent can't run here, so the grant it stores is written directly.
      inDatabase(
        stack.mongoUri,
        `await db.collection('personal_credentials').insertOne({
          userId: process.argv[2], provider: 'google-calendar', providerUserId: 'e2e-google',
          login: process.argv[4], teamId: process.argv[3], encryptedRefreshToken: null,
          accessTokenExpiresAt: null, createdAt: new Date(), updatedAt: new Date(),
        })`,
        userId,
        stack.teamId,
        login,
      )

      try {
        // Options already loaded predate the grant.
        await page.reload()
        await newTask(page)
        await send(
          page,
          'Personal E2E_PERSONAL_TOKEN:google-calendar E2E_DELIVERY:personal-default',
        )
        await page.getByText('ACK E2E_DELIVERY:personal-default').waitFor()
        must(selected(stack, userId).includes('"google-calendar"'), 'a new chat to tick it')
        // Past the selection gate; this stack does not issue direct Google tokens.
        must(
          (await handout(stack, 'E2E_DELIVERY:personal-default')).code === DIRECT_OAUTH_DISABLED,
          'a new chat to reach the direct Google OAuth gate',
        )

        await page.getByRole('button', { name: 'Credentials', exact: true }).last().click()
        await showRows(page)
        const row = page.getByRole('menuitemcheckbox', {
          name: `Google Calendar · You (${login}) · Personal`,
        })

        await row.waitFor()
        must((await row.getAttribute('aria-checked')) === 'true', 'the row to start ticked')
        await page.screenshot({ path: `${artifacts}/personal-google-row-light.png` })
        await row.click()
        await until(
          'the untick to be saved on the conversation',
          async () => selected(stack, userId) === '[]',
        )
        await page.screenshot({ path: `${artifacts}/personal-google-unticked-light.png` })
        await page.keyboard.press('Escape')
        await send(page, 'Again E2E_PERSONAL_TOKEN:google-calendar E2E_DELIVERY:personal-blocked')
        must(
          (await handout(stack, 'E2E_DELIVERY:personal-blocked')).code === NOT_SELECTED,
          'a list without it to refuse it',
        )

        // A conversation with no list keeps its reach. Desktop stores one with every message, so
        // the list is removed and a Trigger, which leaves the selection as it is, runs the turn.
        const sessionId = inDatabase(
          stack.mongoUri,
          `const c = await db.collection('agent_conversations')
            .find({ userId: process.argv[2] }).sort({ updatedAt: -1 }).limit(1).next()
          console.log(c.sessionId)`,
          userId,
        )
        const created = await owner('POST', '/agent/triggers', {
          teamId: stack.teamId,
          targetSessionId: sessionId,
          name: 'Personal credential scope',
          triggerType: 'cron',
          cronExpression: '0 * * * *',
          messageTemplate: 'Run E2E_PERSONAL_TOKEN:google-calendar E2E_DELIVERY:personal-trigger',
        })

        triggerId = (created.body as { id: string }).id
        inDatabase(
          stack.mongoUri,
          `await db.collection('agent_conversations').updateOne({ sessionId: process.argv[2] }, {
            $unset: { 'credentialAccess.personalCredentialIds': '' },
          })`,
          sessionId,
        )
        must(
          (await owner('POST', `/agent/triggers/${triggerId}/test-fire?teamId=${stack.teamId}`))
            .status < 300,
          'the Trigger to fire',
        )
        must(
          (await handout(stack, 'E2E_DELIVERY:personal-trigger')).code === DIRECT_OAUTH_DISABLED,
          'a conversation with no list to reach the direct Google OAuth gate',
        )
      } finally {
        if (triggerId) await owner('DELETE', `/agent/triggers/${triggerId}?teamId=${stack.teamId}`)
        inDatabase(
          stack.mongoUri,
          `await db.collection('personal_credentials').deleteMany({ login: process.argv[2] })`,
          login,
        )
      }
    },
  },
  {
    // #4034: older Tasks can have no team-wide key, which the backend reads as every one.
    // New MCP Tasks now store app defaults (#4259), so recreate the older stored state.
    name: 'a Task with an unset team-wide credential shows it ticked',
    run: async (page, stack) => {
      const owner = client(stack.apiUrl, stack.token)
      const me = (await owner('GET', '/auth/me')).body as { user?: { id: string }; id?: string }
      const userId = me.user?.id ?? me.id ?? ''
      const login = 'e2e-unset@example.com'
      const marker = 'E2E_DELIVERY:personal-unset'

      inDatabase(
        stack.mongoUri,
        `await db.collection('personal_credentials').insertOne({
          userId: process.argv[2], provider: 'google-calendar', providerUserId: 'e2e-google-unset',
          login: process.argv[4], teamId: process.argv[3], encryptedRefreshToken: null,
          accessTokenExpiresAt: null, createdAt: new Date(), updatedAt: new Date(),
        })`,
        userId,
        stack.teamId,
        login,
      )

      try {
        const taskId = await askOverMcp(mcp(owner).tool, stack.teamId, marker)
        const unset = inDatabase(
          stack.mongoUri,
          `const conversations = db.collection('agent_conversations')
          const result = await conversations.updateOne(
            { sessionId: process.argv[2] },
            { $unset: { 'credentialAccess.personalCredentialIds': '' } },
          )
          const task = await conversations.findOne({ sessionId: process.argv[2] })
          console.log(JSON.stringify(result.matchedCount === 1 &&
            !Object.hasOwn(task?.credentialAccess ?? {}, 'personalCredentialIds')))`,
          taskId,
        )

        must(unset === 'true', 'the Task to have no Personal Credential key')

        await page.reload()
        await page.getByRole('tab', { name: 'Jobs' }).click()
        await page
          .getByText(prompt(marker), { exact: true })
          .filter({ visible: true })
          .first()
          .click()
        await page.getByText(`ACK ${marker}`, { exact: true }).waitFor()
        await page.getByRole('button', { name: 'Credentials', exact: true }).last().click()
        await showRows(page)
        const row = page.getByRole('menuitemcheckbox', {
          name: `Google Calendar · You (${login}) · Personal`,
        })

        await row.waitFor()
        await page.screenshot({ path: `${artifacts}/personal-unset-row-light.png` })
        must((await row.getAttribute('aria-checked')) === 'true', 'an unset key to show ticked')
        await page.keyboard.press('Escape')
      } finally {
        inDatabase(
          stack.mongoUri,
          `await db.collection('personal_credentials').deleteMany({ login: process.argv[2] })`,
          login,
        )
      }
    },
  },
]
