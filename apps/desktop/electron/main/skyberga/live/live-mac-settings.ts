// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LivePauseReason } from '../../../../../../packages/skyberga/src/v1.4.ts'

const SOUND_PANES: Partial<Record<LivePauseReason, 'microphone' | 'input'>> = {
  mic_permission: 'microphone',
  mic_unavailable: 'input',
}

/**
 * Opens the list of System Settings that solves the pause Live is in, and nothing for any other.
 * The macOS prompts are loaded on use: Live does not need them otherwise.
 */
export function createLiveMacSettings(pause: () => LivePauseReason | null, screenBinary: string) {
  return async () => {
    const reason = pause()
    const sound = reason && SOUND_PANES[reason]

    if (reason !== 'screen_permission' && !sound) return
    if (process.platform === 'win32') {
      if (!sound) return
      const { shell } = await import('electron')

      await shell.openExternal(
        sound === 'microphone' ? 'ms-settings:privacy-microphone' : 'ms-settings:sound',
      )

      return
    }
    const mac = await import('../../mac-permissions.ts')

    await (sound ? mac.openMacSoundPane(sound) : mac.askMacPermission('screen', screenBinary))
  }
}
