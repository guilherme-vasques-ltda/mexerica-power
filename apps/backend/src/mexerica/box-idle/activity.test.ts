import { describe, expect, test } from 'bun:test'

import { inUse } from './activity'

const quiet = '0.03 0.05 0.01 1/200 4242'
const head =
  '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode'
const HOME = '0100007F'
const ELSEWHERE = '0A00020A'
const LISTEN = '0A'
const OPEN = '01'
/** A row as the kernel prints it. */
const row = (local: string, port: number, remote: string, state: string, uid = 1000) =>
  `   0: ${local}:${port.toString(16).toUpperCase().padStart(4, '0')} ${remote}:C350 ${state} 00000000:00000000 00:00000000 00000000  ${uid}        0 12345 1 0 100 0 0 10 0`
/** The session that asks, and the connections instabox keeps open with nobody on them. */
const asking = [
  'ours 2374',
  '   2223 sshd-session: user [priv]',
  '   2230 sshd-session: user',
  '   2374 sshd-session: user@notty',
  '0      0      172.16.0.2:22       172.16.0.1:54362 users:(("sshd-session",pid=2230,fd=7),("sshd-session",pid=2223,fd=7))',
  '0      0      172.16.0.2:22       172.16.0.1:50200 users:(("sshd-session",pid=2374,fd=7))',
  '0      0      172.16.0.2:38110 192.0.2.7:443   users:(("instabox",pid=1778,fd=4))',
]
const said = (...rows: string[]) =>
  [quiet, head, ...rows, head, ...asking, 'sockets-read'].join('\n')

describe('whether a cloud computer is in use', () => {
  test('nothing running and nobody connected is not', () => {
    expect(inUse(said())).toBe(false)
  })

  test('a machine that did not say who is connected is not taken for unused', () => {
    expect(() => inUse('')).toThrow()
    expect(() => inUse(said().replace('sockets-read', ''))).toThrow()
  })

  test('someone else logged in by SSH is, asking it is not', () => {
    expect(inUse(said('   3001 sshd-session: user@pts/0'))).toBe(true)
    expect(inUse(said('   3001 sshd-session: user@notty'))).toBe(true)
    expect(inUse(said('   3001 sshd: user@pts/0'))).toBe(true)
  })

  test('a visit through instabox is, though it reaches the site from inside', () => {
    const inside = (program: string) =>
      `0      0      127.0.0.1:38078 127.0.0.1:8080 users:(("${program}",pid=2230,fd=9))`

    expect(inUse(said(inside('sshd-session')))).toBe(true)
    expect(inUse(said(inside('node')))).toBe(false)
  })

  test('someone on a site it serves is, a server nobody opened is not', () => {
    const serving = row('00000000', 3000, '00000000', LISTEN)

    expect(inUse(said(serving))).toBe(false)
    expect(inUse(said(serving, row(ELSEWHERE, 3000, 'C0A80105', OPEN)))).toBe(true)
  })

  test('the same over IPv6, where an IPv4 visitor shows as a mapped address', () => {
    const any = '0'.repeat(32)
    const mapped = (v4: string) => `0000000000000000FFFF0000${v4}`
    const serving = row(any, 3000, any, LISTEN)

    expect(inUse(said(serving, row(mapped(ELSEWHERE), 3000, mapped('C0A80105'), OPEN)))).toBe(true)
    expect(inUse(said(serving, row(mapped(HOME), 3000, mapped(HOME), OPEN)))).toBe(false)
    expect(inUse(said(serving, row(any, 3000, '00000000000000000000000001000000', OPEN)))).toBe(
      false,
    )
  })

  test('what the computer itself connects to is not someone using it', () => {
    const outward = row(ELSEWHERE, 50_000, 'C0A80105', OPEN)
    const local = [row(HOME, 5432, '00000000', LISTEN), row(HOME, 5432, HOME, OPEN)]

    expect(inUse(said(outward, ...local))).toBe(false)
  })

  test("instabox's own service never keeps it on; a published container does", () => {
    const visit = (port: number) => [
      row('00000000', port, '00000000', LISTEN, 0),
      row(ELSEWHERE, port, 'C0A80105', OPEN, 0),
    ]
    const published =
      '/usr/bin/docker-proxy -proto tcp -host-ip 0.0.0.0 -host-port 8080 -container-ip 172.17.0.2 -container-port 80'

    expect(inUse(said(...visit(49_983)))).toBe(false)
    expect(inUse(said(...visit(22)))).toBe(false)
    expect(inUse(said(...visit(8080)))).toBe(false)
    expect(inUse(said(...visit(8080), published))).toBe(true)
  })

  test('a program working in the background is', () => {
    expect(inUse(said().replace(quiet, '1.02 0.40 0.20 2/210 99'))).toBe(true)
  })
})
