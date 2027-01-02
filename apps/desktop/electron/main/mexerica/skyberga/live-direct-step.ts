// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { SeenStep } from './seen/flow.ts'
import type { MoveFileStep } from './file-moves.ts'
import type { FileTextStep } from './file-texts.ts'
import type { MacSettingStep } from './mac-settings.ts'
import type { LiveKeysInput, NameInput } from './live-keys.ts'

export type LiveDirectStep =
  | { action: 'keys'; keys: string; draft?: LiveKeysInput['draft'] }
  | { action: 'window_scroll'; direction: 'up' | 'down'; amount: number }
  | { action: 'menu'; menu: string; marked?: true }
  | NameInput
  | { action: 'open_app'; app: string }
  | { action: 'switch_app'; app: string }
  | { action: 'switch_window'; window: string }
  | { action: 'open_url'; url: string }
  | MoveFileStep
  | FileTextStep
  | SeenStep
  | MacSettingStep

export type LiveDirectResult =
  | 'done'
  | 'act_only'
  | 'locked'
  | 'protected_app'
  | 'macos_asks'
  | 'person_busy'
  | 'target_changed'
  | 'not_found'
  | 'app_unsure'
  | 'invalid_request'
  | 'live_paused'
  | 'unconfirmed'
  | 'failed'
