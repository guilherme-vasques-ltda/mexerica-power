// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Scenarios about connecting a provider from the Connectors dialog.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'

import { artifacts, until } from './processes.ts'

import { connectorsPage, openConnectors, openFromSearch } from './ui.ts'

import type { Scenario } from './ui.ts'

// What Cloudflare's authorize endpoint sends back, before any sign-in, for a
// scope the OAuth client is not registered for.
const REJECTION =
  "The requested scope is invalid, unknown, or malformed. The OAuth 2.0 Client is not allowed to request scope 'dns-firewall.read'."

export const connectorScenarios: Scenario[] = [
  {
    // #3848: Connect used to leave the dialog for Settings without starting authorization.
    name: 'a personal Connect starts authorization without leaving the current route',
    run: async (page, stack) => {
      const fixture = await page.evaluateHandle(
        async ({ apiPath, queryPath, teamId }) => {
          const { api } = await import(apiPath)
          const { queryClient } = await import(queryPath)
          const readinessKey = ['github-app-ready', teamId]
          const originalReady = api.atlasGithubAppReady
          const originalStart = api.atlasStartPersonalCredential
          const originalOpen = api.appOpenExternal
          const started: string[] = []
          const opened: string[] = []
          const authorizeUrl = 'https://github.com/login/oauth/authorize?client_id=e2e&state=e2e'

          api.atlasGithubAppReady = async () => true
          await queryClient.cancelQueries({ queryKey: readinessKey, exact: true })
          queryClient.setQueryData(readinessKey, true)
          api.atlasStartPersonalCredential = async (provider: string) => {
            started.push(provider)

            return { authorizeUrl }
          }
          api.appOpenExternal = async (url: string) => {
            opened.push(url)
          }

          return {
            started,
            opened,
            authorizeUrl,
            restore: async () => {
              api.atlasGithubAppReady = originalReady
              api.atlasStartPersonalCredential = originalStart
              api.appOpenExternal = originalOpen
              await queryClient.invalidateQueries({ queryKey: readinessKey, exact: true })
            },
          }
        },
        {
          apiPath: '/src/api.ts',
          queryPath: '/src/lib/query/client.ts',
          teamId: stack.teamId,
        },
      )

      try {
        const catalog = await openConnectors(page)

        await catalog.getByRole('button', { name: /^Open GitHub(?: ·|$)/ }).click()
        const service = connectorsPage(page)
        const connect = service.getByRole('button', { name: 'Connect', exact: true })

        await connect.waitFor()
        const route = page.url()

        await connect.click()
        await until('the personal OAuth URL to open', async () =>
          fixture.evaluate((state) => state.opened.length > 0),
        )
        const evidence = await fixture.evaluate((state) => ({
          providerRequests: state.started,
          openedUrls: state.opened,
          expectedUrl: state.authorizeUrl,
        }))

        assert.deepEqual(evidence.providerRequests, ['github'])
        assert.deepEqual(evidence.openedUrls, [evidence.expectedUrl])
        assert.equal(page.url(), route)
        await connect.waitFor({ state: 'visible' })
        assert.equal(
          await page.getByRole('heading', { name: 'Personal Credentials', exact: true }).count(),
          0,
        )
        writeFileSync(
          `${artifacts}/personal-connect-start.json`,
          JSON.stringify({ ...evidence, routeBefore: route, routeAfter: page.url() }, null, 2),
        )
        await page.screenshot({ path: `${artifacts}/personal-connect-start.png` })
        await service.getByRole('button', { name: 'Back to list' }).click()
      } finally {
        await fixture.evaluate((state) => state.restore())
        await fixture.dispose()
      }
    },
  },
  {
    // #2918: Cloudflare's rejection reached only the mexerica:// deep link; when the app did
    // not receive it, the dialog waited ten minutes and people retried.
    name: 'Cloudflare rejecting the authorization shows its reason in the app',
    run: async (page, stack) => {
      const catalog = await openConnectors(page)

      await catalog.getByRole('button', { name: /^Open Cloudflare(?: ·|$)/ }).click()
      await catalog.getByRole('button', { name: 'Connect', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Connect Cloudflare', exact: true })
      const share = dialog.getByRole('button', { name: 'All members', exact: true })
      const connect = dialog.getByRole('button', {
        name: /^(?:CLOUDFLARE )?Connect with Cloudflare$/,
      })
      const action = await connect.elementHandle()

      assert.equal(
        await share.evaluate(
          (field, button) =>
            Boolean(field.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING),
          action,
        ),
        true,
        'the sharing field appears before the authorization action',
      )
      await share.click()
      await page.screenshot({ path: `${artifacts}/cloudflare-connect-sharing.png` })
      await connect.click()
      await dialog.getByText('Waiting for browser authorization…', { exact: true }).waitFor()
      assert.deepEqual(stack.cloudflareShare(), { mode: 'team', memberIds: [] })
      await page.screenshot({ path: `${artifacts}/cloudflare-waiting.png` })
      // Cloudflare's redirect, answered in place of it. No deep link reaches the app.
      const query = new URLSearchParams({
        state: stack.cloudflareState(),
        error: 'invalid_scope',
        error_description: REJECTION,
      })
      const response = await fetch(`${stack.apiUrl}/cloudflare-app/setup?${query.toString()}`)

      if (!response.ok) throw new Error(`The callback answered ${String(response.status)}`)
      const toasts = page.getByRole('region', { name: 'Notifications' })

      await toasts.getByText(/not allowed to request scope 'dns-firewall\.read'/).waitFor()
      await page.screenshot({ path: `${artifacts}/cloudflare-rejected.png` })
      // Error toasts stay until dismissed; this one would cover the next scenario's dialogs.
      await toasts.getByLabel('Dismiss', { exact: true }).click()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      await openConnectors(page)
    },
  },
  {
    // #6697: custom MCP servers are added, edited and deleted in Connectors, not Team Settings.
    name: 'a custom MCP server is added, edited and deleted from Connectors',
    run: async (page, stack) => {
      const servers = async () => {
        const response = await fetch(`${stack.apiUrl}/teams/${stack.teamId}/mcp-servers`, {
          headers: { authorization: `Bearer ${stack.token}` },
        })

        return ((await response.json()) as { mcpServers: { url: string }[] }).mcpServers
      }

      const connectors = await openConnectors(page)
      const add = connectors.getByRole('button', { name: /^Open Custom MCP server(?: ·|$)/ })
      // Each save tests the server and shows the result; no server answers at this address.
      const closeCheck = async () => {
        const check = page.getByRole('dialog', { name: 'MCP server saved' })

        await check.getByText('Connection test failed', { exact: true }).waitFor()
        await check.getByText('Close', { exact: true }).click()
        await check.waitFor({ state: 'detached' })
      }

      await add.click()
      const created = page.getByRole('dialog', { name: 'New MCP server' })

      await created.getByRole('textbox').first().fill('e2e-tools')
      await created.getByRole('textbox').nth(1).fill('https://mcp.example.com/e2e')
      await created.getByRole('button', { name: 'Save', exact: true }).click()
      await created.waitFor({ state: 'detached' })
      await until('the MCP server to be saved', async () => (await servers()).length === 1)
      await closeCheck()

      await connectors.getByRole('button', { name: 'Open e2e-tools', exact: true }).click()
      // The connector's own page replaces the list.
      await page.getByRole('button', { name: 'Edit', exact: true }).click()
      const edited = page.getByRole('dialog', { name: 'Edit MCP server' })

      await edited.getByRole('textbox').nth(1).fill('https://mcp.example.com/e2e-v2')
      await edited.getByRole('button', { name: 'Save', exact: true }).click()
      await edited.waitFor({ state: 'detached' })
      await until('the MCP server URL to change', async () =>
        (await servers()).some((server) => server.url === 'https://mcp.example.com/e2e-v2'),
      )
      await closeCheck()
      await page.screenshot({ path: `${artifacts}/custom-mcp-connector.png` })

      await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
      await page
        .getByRole('alertdialog', { name: 'Disconnect e2e-tools?' })
        .getByRole('button', { name: 'Disconnect', exact: true })
        .click()
      await until('the MCP server to be deleted', async () => (await servers()).length === 0)
      await openConnectors(page)
      await page.getByRole('button', { name: 'Edit', exact: true }).waitFor({ state: 'hidden' })

      // Team Settings no longer lists them.
      await openFromSearch(page, 'Team settings')
      await page.getByRole('searchbox', { name: 'Search settings' }).waitFor()
      assert.equal(await page.getByText('Own connectors (MCP)', { exact: true }).count(), 0)
      await page.getByRole('button', { name: 'Back to app' }).click()
    },
  },
]
