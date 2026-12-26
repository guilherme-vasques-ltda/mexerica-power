import { expect, test } from 'bun:test'

import { confluenceTools } from '../confluence'
import { authorizeUrl, exchangeCode, refreshGrant, registerClient, verifyProvider } from '../oauth'
import { checkBody } from '../policy'
import { fakeProvider } from '../provider.fixture'

import { pilots } from './index'

const bytes = (message: unknown) => new TextEncoder().encode(JSON.stringify(message))
const call = (name: string) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } })

for (const provider of Object.values(pilots)) {
  test(`${provider.name}: simulated sign-in and rotation stay on the selected service`, async () => {
    const fake = fakeProvider(provider)
    const redirectUri = `https://example.org/official-mcp/callback/${provider.id}`

    await verifyProvider(provider, fake.fetch)
    const clientId = await registerClient(provider, redirectUri, fake.fetch)
    const input = { clientId, redirectUri, verifier: 'v'.repeat(43), state: 'test' }
    const url = authorizeUrl(provider, input)

    expect(new URL(url).searchParams.get('resource')).toBe(provider.resource)
    expect(new URL(url).searchParams.get('scope')).toBe(provider.scopes.join(' ') || null)
    const { code } = fake.approve(url)
    const grant = await exchangeCode(provider, { ...input, code }, fake.fetch)
    const next = await refreshGrant(provider, { clientId, grant }, fake.fetch)

    expect(next.scopes).toEqual([...provider.scopes])
    expect(next.refreshToken).not.toBe(grant.refreshToken)
  })

  test(`${provider.name}: tool list and calls exclude generic executors and other services`, async () => {
    const read = [...provider.readTools][0]!
    const forbidden = [
      'call_api_operation',
      'executeGraphQL',
      'send_campaign',
      'delete_forms',
      'createConfluenceContent',
    ]
    const tools = [read, ...forbidden].map((name) => ({ name }))
    const response = Response.json({ jsonrpc: '2.0', id: 1, result: { tools, nextCursor: 'more' } })
    const list = await confluenceTools(
      response,
      bytes({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      provider.scopes,
      (name, scopes) => provider.readTools.has(name) && provider.pilot!.granted(name, scopes),
    )

    expect(await list.json()).toMatchObject({
      result: { tools: [{ name: read }], nextCursor: 'more' },
    })
    const check = (message: unknown) => checkBody(provider, bytes(message), [], provider.scopes)

    expect(check(call(read))).toEqual({ allowed: true, calls: 1 })
    expect(check([call(read), call(read)]).allowed).toBe(false)
    for (const name of forbidden) expect(check(call(name)).allowed).toBe(false)
  })
}
