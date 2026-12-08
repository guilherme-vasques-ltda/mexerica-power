import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

let reply: () => unknown = () => ({ url: 'https://example.test/install', appSlug: 'app' })
const routes: string[] = []

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (_method: string, route: string) => {
      routes.push(route)

      return reply()
    },
  },
})

const { githubAppReady } = await import('./github-app-ready.ts')

const failure = (code: string) => () => {
  throw new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'x' })}`)
}

test('a server with the GitHub App ready says so, asking for the address only', async () => {
  assert.equal(await githubAppReady('t1'), true)
  assert.deepEqual(routes, ['/teams/t1/github-installations/install-url'])
})

test('a server that says the App is not configured is not ready', async () => {
  reply = failure('github_app_not_configured')
  assert.equal(await githubAppReady('t1'), false)
})

test('any other answer leaves the card as it is', async () => {
  reply = failure('forbidden')
  assert.equal(await githubAppReady('t1'), true)
  reply = () => {
    throw new Error('fetch failed')
  }
  assert.equal(await githubAppReady('t1'), true)
})
