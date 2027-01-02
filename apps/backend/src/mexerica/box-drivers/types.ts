// What every cloud machine provider other than instabox and k8s offers. A machine from one of these
// joins as a plain computer through a join token and is kept in mexerica_cloud_machines, never in
// the device row's box, so no instabox path ever sees it.

export type CloudMachineState = 'running' | 'paused' | 'gone'

/** Optional actions a driver may declare; the Bot is offered only the ones its driver has. */
export type BoxDriverAction =
  | 'pause'
  | 'resume'
  | 'snapshot'
  | 'list_snapshots'
  | 'delete_snapshot'
  | 'restore'
  | 'resize'
  | 'extend'
  | 'fork'
  | 'expose_port'

/** Which machine, on which of the team's accounts with the provider. */
export type CloudMachineRef = { teamId?: string; machineId: string; accountId?: string }

/** How the machine starts the computer's host: the command and what it needs in its environment. */
export type HostStart = { command: string; envs: Record<string, string> }

export type CreateCloudMachine = {
  teamId?: string
  accountId?: string
  label: string
  /** Names this order at the provider: asked again with the same one, it is the same machine. */
  requestId?: string
  /** Installs what the host needs, and must succeed before the host starts. */
  setup?: HostStart
  /** The provider stops it by itself after this long. */
  stopAfterSeconds?: number
  /** Told which machine it is as soon as it is ordered, before anything runs on it. */
  ordered?: (machineId: string) => Promise<void>
  /** Run once the machine is up; it joins the machine as a computer. */
  host: HostStart
  size?: string
}

export type BoxSnapshot = { snapshotId: string; name?: string; createdAt?: string }

/** A machine as the provider lists it, with the order it came from. */
export type ListedCloudMachine = {
  machineId: string
  requestId?: string
  state: CloudMachineState
}

/** What the team's account with the provider has left, when the provider says. */
export type BoxBalance = { amount: number; currency: string }

/** How a team connects its own account with the provider (E0b). */
export type BoxAccountSupport = {
  /** A read that costs nothing; refuses a key the provider does not take with a 400. */
  verifyKey: (apiKey: string) => Promise<void>
  /** What may cost the team money without anyone asking, said on the screen before the key. */
  costNotice?: 'auto_recharge'
  /** What the account spent today in dollars, where the provider says; the account may cap it. */
  spentTodayUsd?: (accountId: string) => Promise<number>
  /** What a machine of `size` costs an hour in dollars, so a dollar cap can weigh it first. */
  priceUsdPerHour?: (size: string) => Promise<number | undefined>
}

export type BoxDriver = {
  provider: string
  /** Only a provider with this takes the team's own accounts. */
  account?: BoxAccountSupport
  /** The machine ends on its own after a while, so its record carries an expiry. */
  ephemeral: boolean
  macos: boolean
  desktop: boolean
  /** Only this server starts its machines, within its own limits; neither apps nor Bots are offered it. */
  serverOnly?: boolean
  create: (input: CreateCloudMachine) => Promise<CloudMachineRef>
  /** Only a provider that keeps the machine while it is stopped has these. */
  pause?: (machine: CloudMachineRef) => Promise<void>
  /** Starts the machine again and makes sure its host runs, which a stop may have ended. */
  resume?: (machine: CloudMachineRef, host: HostStart, stopAfterSeconds?: number) => Promise<void>
  /** True once the machine is gone, also when it already was; false when it may still run. */
  destroy: (machine: CloudMachineRef) => Promise<boolean>
  state: (machine: CloudMachineRef) => Promise<CloudMachineState>
  /** Runs a command on a machine that is on and answers what it wrote; throws when it failed. */
  run?: (machine: CloudMachineRef, step: HostStart) => Promise<string>
  /** Every machine this server ordered that still exists there, recorded here or not. */
  recoverOrder?: (request: {
    teamId: string
    accountId: string
    requestId: string
  }) => Promise<string | null>
  listOwn?: () => Promise<ListedCloudMachine[]>
  snapshot?: (machine: CloudMachineRef, name?: string) => Promise<{ snapshotId: string }>
  /** Only this machine's snapshots. */
  listSnapshots?: (machine: CloudMachineRef) => Promise<BoxSnapshot[]>
  /** Refuses a snapshot that is not this machine's. */
  deleteSnapshot?: (machine: CloudMachineRef, snapshotId: string) => Promise<void>
  /** Puts the machine's disks back to one of its own snapshots; what changed since is lost. */
  restore?: (machine: CloudMachineRef, snapshotId: string) => Promise<void>
  resize?: (machine: CloudMachineRef, size: string) => Promise<void>
  extend?: (machine: CloudMachineRef, until: Date) => Promise<void>
  /** A copy of the machine that joins as a new computer, like a created one. */
  fork?: (machine: CloudMachineRef, input: CreateCloudMachine) => Promise<CloudMachineRef>
  exposePort?: (machine: CloudMachineRef, port: number) => Promise<{ url: string }>
  balance?: (accountId?: string) => Promise<BoxBalance | undefined>
}

/** What the device list may tell an app about a provider. */
export type BoxProviderSummary = {
  id: string
  actions: BoxDriverAction[]
  ephemeral: boolean
  macos: boolean
  desktop: boolean
}
