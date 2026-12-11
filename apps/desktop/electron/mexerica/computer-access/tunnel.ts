// Standing-access wiring for a computer's tunnel (MEP-393): the switches in
// the status, the instances method that changes them, and the Mac-side gates
// on the tool streams. Shared by the Desktop and the CLI host.
import { createDockTerminalStream } from '../../agent/dock-terminal.ts'

import {
  computerAccessAllows,
  readComputerAccess,
  withComputerAccessRequest,
} from '../../main/local-runtime/computer-access.ts'
import { localToolStreams } from '../../main/local-runtime/cua-stream.ts'

import type { SocketLike, TunnelClientDeps } from '../../main/local-runtime/tunnel-streams.ts'
import type { LocalRuntimeTunnelStatus } from '../../main/local-runtime/tunnel-protocol.ts'

export type ComputerAccessTunnel = {
  status: () => LocalRuntimeTunnelStatus
  instances: ((request: unknown) => Promise<unknown>) | undefined
}

/** Wraps a tunnel's status/instances with the standing-access switches. */
export function withComputerAccessTunnel(
  tunnel: {
    status: () => LocalRuntimeTunnelStatus
    instances?: (request: unknown) => Promise<unknown>
  },
  dataDir: string,
  changed: () => void,
): ComputerAccessTunnel {
  return {
    status: () => ({ ...tunnel.status(), computerAccess: readComputerAccess(dataDir) }),
    instances: withComputerAccessRequest(tunnel.instances, dataDir, changed),
  }
}

/** The tool streams with the Mac-side standing-access gates installed. */
export function gatedToolStreams(
  bundleRoot: string,
  ask: (() => void) | undefined,
  platform: Parameters<typeof localToolStreams>[2],
  dataDir: string,
  humanHolds: () => boolean,
): Partial<Pick<TunnelClientDeps, 'connectExec' | 'connectCua' | 'connectTerminal'>> {
  const gate = (kind: 'screen' | 'apps' | 'terminal') =>
    computerAccessAllows(readComputerAccess(dataDir), kind, humanHolds())

  const streams = localToolStreams(bundleRoot, ask, platform, gate, () => gate('terminal'))

  return {
    connectExec: streams.connectExec as () => SocketLike,
    ...(streams.connectCua ? { connectCua: streams.connectCua } : {}),
    connectTerminal: () => createDockTerminalStream(() => gate('terminal')),
  }
}

/** Everything a host needs: the wrapped status/instances and the gated streams. */
export function computerAccessTunnelDeps(args: {
  tunnel: {
    status: () => LocalRuntimeTunnelStatus
    instances?: (request: unknown) => Promise<unknown>
  }
  dataDir: string
  changed: () => void
  bundleRoot: string
  ask: (() => void) | undefined
  platform: Parameters<typeof localToolStreams>[2]
  humanHolds: () => boolean
}): ComputerAccessTunnel & ReturnType<typeof gatedToolStreams> {
  return {
    ...withComputerAccessTunnel(args.tunnel, args.dataDir, args.changed),
    ...gatedToolStreams(args.bundleRoot, args.ask, args.platform, args.dataDir, args.humanHolds),
  }
}

/** Positional form for hosts with little room: tunnel, dir, change, bundle, ask, hold. */
export function desktopAccessDeps(
  tunnel: {
    status: () => LocalRuntimeTunnelStatus
    instances?: (request: unknown) => Promise<unknown>
  },
  dataDir: string,
  changed: () => void,
  bundleRoot: string,
  ask: (() => void) | undefined,
  humanHolds: () => boolean,
) {
  return computerAccessTunnelDeps({
    tunnel,
    dataDir,
    changed,
    bundleRoot,
    ask,
    platform: process.platform,
    humanHolds,
  })
}

export { desktopAccessDeps as accessDeps }

/** The CLI host's form: its wrapped status/instances plus the gated streams. */
export function cliAccessDeps(
  wrapped: readonly [
    () => LocalRuntimeTunnelStatus,
    ((request: unknown) => Promise<unknown>) | undefined,
  ],
  dataDir: string,
  bundleRoot: string,
  tunnel: { sendStatus?: () => void } | undefined,
) {
  const [statusOf, instancesOf] = wrapped

  return desktopAccessDeps(
    { status: statusOf, instances: instancesOf },
    dataDir,
    () => tunnel?.sendStatus(),
    bundleRoot,
    undefined,
    () => false,
  )
}
