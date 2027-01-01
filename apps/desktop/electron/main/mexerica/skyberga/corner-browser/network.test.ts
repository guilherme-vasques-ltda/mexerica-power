import assert from 'node:assert/strict'
import { connect } from 'node:net'
import test from 'node:test'
import { modelOrigin, webDestination } from './destination.ts'
import { openEgress, publicTarget } from './egress.ts'

test('the site, frames and requests can only navigate to public HTTPS', () => {
  for (const rejected of [
    'http://example.org',
    'file:///page',
    'data:text/plain,page',
    'blob:https://example.org/1',
    'https://example.org:8443',
    'https://user:word@example.org',
    'https://localhost.',
    'https://test.local.',
    'https://test.home.arpa.',
    'https://127.1',
    'https://0x7f000001',
    'https://[::ffff:7f00:1]',
    'https://[fe80::1]',
    'https://169.254.169.254',
  ])
    assert.equal(webDestination(rejected), null, rejected)

  assert.equal(webDestination('https://example.org/welcome')?.hostname, 'example.org')
})

test('model-origin navigation cannot include a path, query, fragment or credentials', () => {
  assert.equal(modelOrigin('https://example.org/'), 'https://example.org')
  for (const suffix of ['/welcome', '/?q=text', '/#text', '/?'])
    assert.equal(modelOrigin(`https://example.org${suffix}`), null)
  assert.equal(modelOrigin('https://user@example.org'), null)
})

test('the upstream socket gets a checked numeric address, with no second name lookup', async () => {
  const publicAddress = { address: [93, 184, 215, 14].join('.'), family: 4 }
  const privateAddress = { address: [192, 168, 1, 1].join('.'), family: 4 }

  assert.deepEqual(
    await publicTarget('example.org:443', async (host) => {
      assert.equal(host, 'example.org')

      return [publicAddress]
    }),
    publicAddress,
  )
  assert.equal(
    await publicTarget('example.org:443', async () => [publicAddress, privateAddress]),
    null,
  )
  assert.equal(await publicTarget('example.org:443', async () => []), null)
  for (const authority of ['localhost:443', '127.1:443', 'user@example.org:443', 'example.org:80'])
    assert.equal(await publicTarget(authority, () => assert.fail('must fail before lookup')), null)
})

test('the proxy refuses ordinary HTTP and closes connections when its guest ends', async () => {
  const proxy = await openEgress()
  const { hostname, port } = new URL(proxy.proxyRules)
  const client = connect({ host: hostname, port: Number(port) })
  const reply: Buffer[] = []
  const finished = new Promise<string>((resolve, reject) => {
    client.on('data', (data: Buffer) => reply.push(data))
    client.once('error', reject)
    client.once('close', () => resolve(Buffer.concat(reply).toString()))
  })

  try {
    client.write('GET http://example.org/ HTTP/1.1\r\nHost: example.org\r\n\r\n')
    assert.match(await finished, /^HTTP\/1.1 403/u)
  } finally {
    client.destroy()
    proxy.close()
  }
})
