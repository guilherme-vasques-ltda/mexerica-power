// The two macOS grants this Mac's own screen needs (mac-screen-host.swift): Screen Recording
// to show it and Accessibility to send input. Onboarding asks for them before anyone opens
// the screen, so a Mac that looks connected also takes clicks and keys (#2947). The host
// still checks them itself; this only reads and asks.

import path from 'node:path'

import { app, shell, systemPreferences } from 'electron'

import { askAccessibility } from './local-runtime/mac-screen-app.ts'
import { screenPermission } from './local-runtime/screen-permission-probe.ts'

export type MacPermission = 'screen' | 'accessibility'

/** Whether Nuphos holds each grant; null off macOS, where neither applies. */
export type MacPermissions = Record<MacPermission, boolean> | null

const PANES: Record<MacPermission, string> = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
}

export function readMacPermissions(): MacPermissions {
  if (process.platform !== 'darwin') return null

  return {
    screen: systemPreferences.getMediaAccessStatus('screen') === 'granted',
    accessibility: systemPreferences.isTrustedAccessibilityClient(false),
  }
}

let pendingScreenCheck: Promise<boolean> | undefined

export async function readDesktopMacPermissions(binary: string): Promise<MacPermissions> {
  if (process.platform !== 'darwin') return null
  pendingScreenCheck ??= screenPermission(binary, false).finally(() => {
    pendingScreenCheck = undefined
  })

  return {
    screen: await pendingScreenCheck,
    accessibility: systemPreferences.isTrustedAccessibilityClient(false),
  }
}

/**
 * Asks macOS for the grant, then opens its list in System Settings, where the person turns
 * Nuphos on. macOS lists an app only once it has asked: Accessibility through the trust
 * prompt, Screen Recording through a first capture.
 */
export async function askMacPermission(permission: MacPermission, binary?: string): Promise<void> {
  if (process.platform !== 'darwin') return
  if (permission === 'accessibility') askAccessibility()
  else if (binary) void screenPermission(binary, true)
  await shell.openExternal(PANES[permission])
}

const SOUND_PANES = {
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  input: 'x-apple.systempreferences:com.apple.preference.sound?input',
}

/** Opens the microphone permission list, or the choice of input device. It asks macOS nothing. */
export async function openMacSoundPane(pane: keyof typeof SOUND_PANES): Promise<void> {
  if (process.platform === 'darwin') await shell.openExternal(SOUND_PANES[pane])
}

/**
 * Selects this Nuphos.app in Finder, so it can be dragged into a System Settings list that
 * does not show it, after an update or when an old entry points somewhere else.
 */
export function revealMacApp(): void {
  if (process.platform !== 'darwin') return
  // The executable is Nuphos.app/Contents/MacOS/Nuphos.
  shell.showItemInFolder(path.resolve(app.getPath('exe'), '../../..'))
}

/** macOS applies a new Screen Recording grant only to a freshly started app. */
export function relaunchApp(): void {
  if (process.platform !== 'darwin') return
  app.relaunch()
  app.quit()
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
