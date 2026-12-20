// What every cloud machine provider other than instabox and k8s offers. A machine from one of these
// joins as a plain computer through a join token and is kept in mexerica_cloud_machines, never in
// the device row's box, so no instabox path ever sees it.

export type CloudMachineState = 'running' | 'paused' | 'gone'

/** Optional actions a driver may declare; the Bot is offered only the ones its driver has. */
export type BoxDriverAction = 'pause' | 'resume' | 'snapshot' | 'restore' | 'resize' | 'extend'

/** Which machine, on which of the team's accounts with the provider. */
export type CloudMachineRef = { machineId: string; accountId?: string }

/** How the machine starts the computer's host: the command and what it needs in its environment. */
export type HostStart = { command: string; envs: Record<string, string> }

export type CreateCloudMachine = {
  accountId?: string
  label: string
  /** Run once the machine is up; it joins the machine as a computer. */
  host: HostStart
  size?: string
}

export type BoxDriver = {
  provider: string
  /** The machine ends on its own after a while, so its record carries an expiry. */
  ephemeral: boolean
  macos: boolean
  desktop: boolean
  create: (input: CreateCloudMachine) => Promise<CloudMachineRef>
  /** Only a provider that keeps the machine while it is stopped has these. */
  pause?: (machine: CloudMachineRef) => Promise<void>
  /** Starts the machine again and makes sure its host runs, which a stop may have ended. */
  resume?: (machine: CloudMachineRef, host: HostStart) => Promise<void>
  /** True once the machine is gone, also when it already was; false when it may still run. */
  destroy: (machine: CloudMachineRef) => Promise<boolean>
  state: (machine: CloudMachineRef) => Promise<CloudMachineState>
  snapshot?: (machine: CloudMachineRef) => Promise<{ snapshotId: string }>
  restore?: (machine: CloudMachineRef, snapshotId: string) => Promise<void>
  resize?: (machine: CloudMachineRef, size: string) => Promise<void>
  extend?: (machine: CloudMachineRef, until: Date) => Promise<void>
}

/** What the device list may tell an app about a provider. */
export type BoxProviderSummary = {
  id: string
  actions: BoxDriverAction[]
  ephemeral: boolean
  macos: boolean
  desktop: boolean
}
