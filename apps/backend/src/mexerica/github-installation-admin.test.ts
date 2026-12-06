import { afterEach, describe, expect, test } from 'bun:test'

import { userAdministersAccount } from './github-installation-admin'

const realFetch = globalThis.fetch

function stubGithub(routes: Record<string, { status?: number; body: unknown }>) {
  const seen: string[] = []

  globalThis.fetch = ((input: Request | string | URL) => {
    const path = new URL(String(input)).pathname

    seen.push(path)
    const hit = routes[path]

    return Promise.resolve(
      hit
        ? new Response(JSON.stringify(hit.body), { status: hit.status ?? 200 })
        : new Response('{}', { status: 404 }),
    )
  }) as typeof fetch

  return seen
}

afterEach(() => {
  globalThis.fetch = realFetch
})

const ORG = { id: 1, login: 'acme', type: 'Organization' }
const PERSON = { id: 9, login: 'ana', type: 'User' }

describe('userAdministersAccount', () => {
  test('an organization owner administers the organization', async () => {
    stubGithub({
      '/user/memberships/orgs/acme': { body: { state: 'active', role: 'admin' } },
    })

    expect(await userAdministersAccount('t', ORG)).toBe(true)
  })

  test('an ordinary member does not', async () => {
    stubGithub({
      '/user/memberships/orgs/acme': { body: { state: 'active', role: 'member' } },
    })

    expect(await userAdministersAccount('t', ORG)).toBe(false)
  })

  test('a collaborator on one repository has no membership and does not', async () => {
    stubGithub({})

    expect(await userAdministersAccount('t', ORG)).toBe(false)
  })

  test('a pending owner invitation does not', async () => {
    stubGithub({
      '/user/memberships/orgs/acme': { body: { state: 'pending', role: 'admin' } },
    })

    expect(await userAdministersAccount('t', ORG)).toBe(false)
  })

  test('the owner of a personal account administers it', async () => {
    stubGithub({ '/user': { body: { id: 9 } } })

    expect(await userAdministersAccount('t', PERSON)).toBe(true)
  })

  test("someone else's personal account is refused", async () => {
    stubGithub({ '/user': { body: { id: 10 } } })

    expect(await userAdministersAccount('t', PERSON)).toBe(false)
  })

  test('a GitHub failure or an unknown account type is refused', async () => {
    stubGithub({ '/user': { status: 500, body: {} } })
    expect(await userAdministersAccount('t', PERSON)).toBe(false)

    globalThis.fetch = (() => Promise.reject(new Error('down'))) as unknown as typeof fetch
    expect(await userAdministersAccount('t', ORG)).toBe(false)
    expect(await userAdministersAccount('t', { id: 1, login: 'x', type: 'Bot' })).toBe(false)
  })
})
