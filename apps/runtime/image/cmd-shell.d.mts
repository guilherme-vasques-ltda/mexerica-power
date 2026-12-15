// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type CmdCommand = {
  file: string
  args: string[]
  shell: false
  windowsVerbatimArguments?: true
  envPatch?: Readonly<Record<string, string>>
}

export function cmdShell(file: string, args?: readonly string[], platform?: string): CmdCommand

export function cmdLaunchOptions(
  command: Omit<CmdCommand, 'shell'>,
  env?: NodeJS.ProcessEnv,
): { shell: false; windowsVerbatimArguments?: true; env?: NodeJS.ProcessEnv }
