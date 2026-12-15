import { execFile } from 'node:child_process'
import { win32 } from 'node:path'

export type SystemCommand = (file: string, args: string[], signal: AbortSignal) => Promise<string>

export const systemOptions = {
  shell: false,
  windowsHide: true,
  timeout: 3_000,
  maxBuffer: 2 * 1024 * 1024,
  env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
} as const

export const runSystemCommand: SystemCommand = (file, args, signal) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { ...systemOptions, signal }, (error, stdout, stderr) => {
      if (error instanceof Error) reject(Object.assign(error, { stdout, stderr }))
      else if (error) reject(new Error('Diagnostics command failed'))
      else resolve(stdout)
    })
  })

export const windowsSystem = (file: string) =>
  win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', file)

export const powerShell = () => windowsSystem('WindowsPowerShell\\v1.0\\powershell.exe')
export const powerShellArgs = (script: string) => [
  '-NoProfile',
  '-NonInteractive',
  '-Command',
  `[Console]::OutputEncoding = [Text.UTF8Encoding]::new(); $ErrorActionPreference = 'Stop'; ${script}`,
]
