// Use that moves nothing through the computer's tunnel: someone on a port it serves (a site, an
// SSH session) or a program working in the background. Asked of the machine itself.
//
// instabox reaches the machine by SSH for everything: a login, a visit to a published port (sshd
// then connects to that port from inside), and this very question. So an open SSH connection says
// nothing by itself; what sshd is doing with it does.

/** Ends the list of sockets, so a machine that could not list them is not taken for unused. */
const READ = 'sockets-read'

/**
 * Prints the load, the TCP tables, the ports Docker publishes, the SSH sessions (this one is
 * the parent of the shell) and which program holds each connection, which only root may see.
 */
export const ACTIVITY_COMMAND = [
  'cat /proc/loadavg',
  'cat /proc/net/tcp /proc/net/tcp6 2>/dev/null',
  'ps -eo args 2>/dev/null | grep "[d]ocker-proxy"',
  'echo "ours $PPID"',
  'ps -eo pid=,args= | grep -E "^ *[0-9]+ sshd[^ ]*: "',
  `sudo -n ss -Htnp state established && echo ${READ}`,
  'true',
].join('; ')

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

/** Someone logged in by SSH: sshd names the session `user@pts/0`, or `user@notty` for a command. */
function loggedIn(lines: string[]): boolean {
  const ours = lines
    .find((line) => line.startsWith('ours '))
    ?.slice(5)
    .trim()

  return lines.some((line) => {
    const pid = /^\s*(\d+) sshd\S*: \S+@\S+/u.exec(line)?.[1]

    return pid !== undefined && pid !== ours
  })
}

/** Someone on a port through instabox: sshd holds a connection that is not its own. */
const visited = (lines: string[]) =>
  lines.some((line) => {
    const port = /^\s*\d+\s+\d+\s+\S+:(\d+)\s.*users:\(\("sshd/u.exec(line)?.[1]

    return port !== undefined && Number(port) !== SSH
  })

/**
 * Whether the machine is in use by what the command printed. A port a system service opened
 * does not count, save Docker's: instabox's own service would keep every computer on.
 */
export function inUse(output: string): boolean {
  const lines = output.split('\n')

  if (!lines.includes(READ)) throw new Error('The computer did not say who is connected to it')
  if (loggedIn(lines) || visited(lines)) return true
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
      state === LISTEN && (uid !== 0 || published.has(port)) ? [port] : [],
    ),
  )

  return sockets.some(
    ({ state, port, remote }) => state === ESTABLISHED && served.has(port) && !loopback(remote),
  )
}
