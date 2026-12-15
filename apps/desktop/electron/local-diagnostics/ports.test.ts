import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  endpointKey,
  normalizeListeners,
  parseLsofListeners,
  parseNetstatListeners,
  parseProcTcpListeners,
  parseSsListeners,
  parseWindowsTcpJson,
} from './ports.ts'

test('lsof preserves distinct IPv4 and IPv6 wildcards, validates and sanitizes fields', () => {
  const rows = parseLsofListeners(
    'p421\ncno\u001bde\nf1\ntIPv4\nn*:3000\nf2\ntIPv6\nn*:3000\nn[::1]:65535\n' +
      'n127.0.0.1:0\nn127.0.0.1:65536\nn127.0.0.1:65535->10.0.0.1:80\np?\nn127.0.0.1:87\n',
  )

  assert.deepEqual(
    rows.map(({ address, port, family, pid, name }) => [address, port, family, pid, name]),
    [
      ['*', 3000, 'ipv4', 421, 'node'],
      ['*', 3000, 'ipv6', 421, 'node'],
      ['::1', 65535, 'ipv6', 421, 'node'],
      ['127.0.0.1', 87, 'ipv4', null, null],
    ],
  )
  assert.equal(normalizeListeners([...rows, ...rows]).length, 4)
})

test('ss uses the local endpoint and preserves multiple processes with the same socket', () => {
  const rows = parseSsListeners(
    'LISTEN 0 511 127.0.0.1:5173 0.0.0.0:* users:(("node",pid=19,fd=8),("bun",pid=20,fd=4))\n' +
      'LISTEN 0 5 [::]:80 [::]:*\nLISTEN 0 5 *:443 *:*\nESTAB 0 0 127.0.0.1:20 127.0.0.1:40\n',
  )

  assert.deepEqual(
    rows.map(({ port, address, pid }) => [port, address, pid]),
    [
      [5173, '127.0.0.1', 19],
      [5173, '127.0.0.1', 20],
      [80, '::', null],
      [443, '*', null],
    ],
  )
})

test('procfs handles TCP hex fields, connection state, inode, and loopback', () => {
  const fixture = (address: string, state: string) =>
    `0: ${address}:1F90 00000000:0000 ${state} 0:0 0:0 0 1000 0 42`
  const v4 = parseProcTcpListeners(
    [fixture('0100007F', '0A'), fixture('00000000', '01')].join('\n'),
    'ipv4',
  )
  const v6 = parseProcTcpListeners(fixture('00000000000000000000000001000000', '0A'), 'ipv6')

  assert.deepEqual(
    v4.map(({ address, port, inode }) => [address, port, inode]),
    [['127.0.0.1', 8080, '42']],
  )
  assert.deepEqual(
    v6.map(({ family, address }) => [family, address]),
    [['ipv6', '0:0:0:0:0:0:0:1']],
  )
  assert.equal(endpointKey(v6[0]), endpointKey({ address: '::1', port: 8080, family: 'ipv6' }))
})

test('Windows JSON accepts one, many and no listeners, with a localized netstat fallback', () => {
  const item = { LocalAddress: '::', LocalPort: 443, OwningProcess: 400 }

  assert.equal(parseWindowsTcpJson(JSON.stringify(item))[0].pid, 400)
  assert.equal(
    parseWindowsTcpJson(JSON.stringify([item, {}, { ...item, LocalPort: 3.5 }])).length,
    1,
  )
  assert.deepEqual(parseWindowsTcpJson('null'), [])
  assert.deepEqual(parseWindowsTcpJson(''), [])
  const fallback = parseNetstatListeners(
    'TCP [::]:443 [::]:0 ABHÖREN 400\nTCP [::]:443 [::1]:40 ESTABLISHED 400\nUDP [::]:443 *:* 400',
  )

  assert.deepEqual(
    fallback.map(({ address, pid }) => [address, pid]),
    [['::', 400]],
  )
})

test('ss keeps a scoped IPv4 listener distinct from the same address on another interface', () => {
  const rows = parseSsListeners(
    'LISTEN 0 4096 127.0.0.53%lo:53 0.0.0.0:* users:(("resolver",pid=900,fd=12))\n' +
      'LISTEN 0 4096 127.0.0.53%eth0:53 0.0.0.0:*\n' +
      'LISTEN 0 4096 127.0.0.53%:53 0.0.0.0:*',
  )

  assert.deepEqual(
    rows.map(({ address, family, port, pid }) => [address, family, port, pid]),
    [
      ['127.0.0.53%lo', 'ipv4', 53, 900],
      ['127.0.0.53%eth0', 'ipv4', 53, null],
    ],
  )
  assert.equal(normalizeListeners(rows).length, 2)
})
