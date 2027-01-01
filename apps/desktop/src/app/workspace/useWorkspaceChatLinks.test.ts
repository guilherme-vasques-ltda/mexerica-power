import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'

import { hasComputer } from '../../mexerica/computer/here.ts'
import {
  openStorageSetupLink,
  STORAGE_CONNECT_ANCHOR,
  STORAGE_CONNECT_LINK,
} from '../../mexerica/files/settings-link.ts'

// Execute the real hook with synchronous hooks and navigation boundary spies.
function setup(teamId: string | null = 'team') {
  const opened: { href: string; beside?: boolean }[] = []
  const external: string[] = []
  const settings: string[] = []
  const source = readFileSync(new URL('./useWorkspaceChatLinks.tsx', import.meta.url), 'utf8')
  const exports: Record<
    string,
    (...args: unknown[]) => Record<string, (...args: unknown[]) => unknown>
  > = {}

  // Only repository-owned source is evaluated; no user or network input.
  // eslint-disable-next-line sonarjs/code-eval
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports,
      require(name: string) {
        if (name === 'react')
          return {
            useCallback: (fn: unknown) => fn,
            useMemo: (fn: () => unknown) => fn(),
            useEffect: () => undefined,
          }
        if (name.endsWith('/api'))
          return {
            api: {
              appOpenExternal: async (href: string) => {
                external.push(href)
              },
            },
          }
        if (name.endsWith('/appRoutes'))
          return {
            emptyNavigation: (_scope: unknown, page: string, params: { browserUrl: string }) => ({
              page,
              params,
            }),
            pageLocationForNavigation: (nav: { page: string; params: { browserUrl: string } }) => ({
              href: `${nav.page}?url=${encodeURIComponent(nav.params.browserUrl)}`,
            }),
          }
        if (name.endsWith('/external-link'))
          return {
            isBindableGithubLink: (href: string) =>
              /^https:\/\/github.com\/[^/]+\/[^/]+\/pull\/\d+/.test(href),
            appPathForExternalLink: () => '/bound/github/pull',
          }
        if (name.endsWith('/githubRefs'))
          return {
            githubRef: (href: string) =>
              /^https:\/\/github.com\/[^/]+\/[^/]+\/(pull|issues)\/\d+/.test(href) ? {} : null,
          }
        if (name.endsWith('/useStableCallback')) return { useStableCallback: (fn: unknown) => fn }
        if (name.endsWith('/WorkspacePaneContext'))
          return { useWorkspacePane: () => ({ active: true }) }
        if (name.endsWith('/useChatLinkMenuActions')) return { useChatLinkMenuActions: () => ({}) }
        if (name.endsWith('/files/settings-link')) return { openStorageSetupLink }
        if (name.endsWith('/computer/here')) return { hasComputer }

        return {}
      },
    },
  )
  const links = exports.useWorkspaceChatLinks({
    teamId,
    openSettingsSection: (section: string) => settings.push(section),
    accountsByTeam: {},
    githubInstallationsByTeam: {},
    grafanaInstancesByTeam: {},
    openNuphosLinkInNewTab: (href: string, beside?: boolean) => {
      opened.push({ href, beside })

      return true
    },
  })

  return { links, opened, external, settings }
}

const url = 'https://github.com/acme/app/pull/42/files#diff-1'

test('the storage help link only opens its native settings after a click in a team', () => {
  const { links, settings, opened, external } = setup()

  assert.deepEqual(settings, [])
  assert.equal(links.openNuphosLinkFromChat(`${STORAGE_CONNECT_LINK}?team=other`), true)
  assert.deepEqual(settings, [])
  opened.length = 0
  assert.equal(links.openNuphosLinkFromChat(STORAGE_CONNECT_LINK), true)
  assert.deepEqual(settings, [STORAGE_CONNECT_ANCHOR])
  assert.deepEqual(opened, [])
  assert.deepEqual(external, [])

  const noTeam = setup(null)

  assert.equal(noTeam.links.openNuphosLinkFromChat(STORAGE_CONNECT_LINK), true)
  assert.deepEqual(noTeam.settings, [])
  assert.deepEqual(noTeam.external, [])
})

test('GitHub chat badges open the browser tab and retain deep links', () => {
  const { links, opened, external } = setup()

  assert.equal(links.openNuphosLinkFromChat(url), true)
  assert.deepEqual(opened, [{ href: `team.browser?url=${encodeURIComponent(url)}`, beside: false }])
  assert.deepEqual(external, [])
})

test('GitHub repository and workflow links keep their bound pages', () => {
  const { links, opened } = setup()
  const actions = 'https://github.com/acme/app/actions'

  assert.equal(links.openNuphosLinkFromChat(actions), true)
  assert.deepEqual(opened, [{ href: actions, beside: false }])
})

test('GitHub modifier click opens its browser tab beside the conversation', () => {
  const { links, opened, external } = setup()

  assert.equal(links.openNuphosLinkFromChat(url, true), true)
  assert.equal(opened[0]?.beside, true)
  assert.deepEqual(external, [])
})

test('linked GitHub badges use browser routing even for bound repositories', () => {
  const { links, opened, external } = setup()

  links.stableOpenSessionResource(url, false)
  assert.equal(opened[0]?.href, `team.browser?url=${encodeURIComponent(url)}`)
  assert.deepEqual(external, [])
})

test('explicit external action remains available on linked badges', () => {
  const { links, opened, external } = setup()

  links.stableOpenSessionResource(url, true)
  assert.deepEqual(opened, [])
  assert.deepEqual(external, [url])
})

test('without a computer, a link leaves for a tab of the browser itself', () => {
  const page = globalThis as { mexericaNoComputer?: boolean }

  page.mexericaNoComputer = true
  try {
    const { links, opened } = setup()

    links.openNuphosLinkFromChat(url)
    assert.deepEqual(opened, [])
  } finally {
    delete page.mexericaNoComputer
  }
})
