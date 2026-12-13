// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../i18n'

import type { BoxMode } from '../api/box-types'

export function IsolatedBoxNotice({ mode }: { mode?: BoxMode }) {
  if (mode !== 'isolated-v1') return null

  return (
    <p className="text-[12.5px] leading-5 text-secondary">
      {t(
        'Bots and terminals in this Box can work on project files and install project dependencies, but cannot install system packages, use Docker, or change services. Share only what is needed. Process debugging with gdb and strace is unavailable.',
      )}
    </p>
  )
}
