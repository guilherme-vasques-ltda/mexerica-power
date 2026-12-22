// Use that moves nothing through the computer's tunnel: someone on a port it serves (a site, an
// SSH session) or a program working in the background. Asked of the machine itself.

/** Prints the load, the TCP tables and the ports Docker publishes. */
export const ACTIVITY_COMMAND =
  'cat /proc/loadavg; cat /proc/net/tcp /proc/net/tcp6 2>/dev/null; ps -eo args 2>/dev/null | grep "[d]ocker-proxy"; true'

/** One program busy half of the last minute. */
const WORKING_LOAD = 0.5
const ESTABLISHED = '01'
const LISTEN = '0A'
const SSH = 22

type Socket = { port: number; remote: string; state: string; uid: number }

function parseSocket(line: string): Socket | undefined {
  const [slot, local = '', remote = '', state = '', , , , uid] = line.trim().split(/\s+/u)

  if (!slot || !/^\d+:$/u.test(slot)) return undefined

  return {
    port: Number.parseInt(local.split(':')[1] ?? '', 16),
    remote: remote.split(':')[0] ?? '',
    state,
    uid: Number(uid),
  }
}

/** The kernel prints each 4 bytes reversed, so 127.x.x.x ends in 7F. */
const loopback = (address: string) =>
  address === '00000000000000000000000001000000' ||
  (/^(?:0{16}FFFF0000)?[0-9A-F]{8}$/u.test(address) && address.endsWith('7F'))

/**
 * Whether the machine is in use by what the command printed. A port a system service opened
 * does not count, save SSH and Docker's: instabox's own service would keep every computer on.
 */
export function inUse(output: string): boolean {
  const lines = output.split('\n')

  if (Number.parseFloat(lines[0] ?? '') >= WORKING_LOAD) return true
  const published = new Set(
    lines.flatMap((line) => {
      const port = line.includes('docker-proxy') && /-host-port[ =](\d+)/u.exec(line)?.[1]

      return port ? [Number(port)] : []
    }),
  )
  const sockets = lines.map(parseSocket).filter((socket) => socket !== undefined)
  const served = new Set(
    sockets.flatMap(({ state, port, uid }) =>
      state === LISTEN && (uid !== 0 || port === SSH || published.has(port)) ? [port] : [],
    ),
  )

  return sockets.some(
    ({ state, port, remote }) => state === ESTABLISHED && served.has(port) && !loopback(remote),
  )
}
