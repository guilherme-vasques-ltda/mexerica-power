import { useCallback, useSyncExternalStore } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'
import { inviteToOutsideCheck } from '../outside-check/invite'

import {
  onDefaultPermissionModeSaved,
  resolveDefaultPermissionMode,
  saveDefaultPermissionMode,
} from './mode'
import { useCatastropheGuard } from './useApprovalDefault'

import type { PermissionMode } from '../../lib/permissionMode'

const isMode = (value: unknown): value is PermissionMode => value === 'auto' || value === 'bypass'

/** Settings → Action approval: the mode new conversations on this computer start in. */
export function ActionApprovalSection() {
  const guarded = useCatastropheGuard()
  const read = useCallback(() => resolveDefaultPermissionMode(localStorage, guarded), [guarded])
  const mode = useSyncExternalStore(onDefaultPermissionModeSaved, read, read)
  const options = [
    {
      value: 'bypass',
      label: t('Approve automatically'),
      description: guarded
        ? t('Bots act without asking. Dangerous commands still ask for confirmation.')
        : t('Bots act without asking.'),
    },
    {
      value: 'auto',
      label: t('Ask first'),
      description: t('Bots ask before actions that change something.'),
    },
  ]
  const selected = options.find((option) => option.value === mode) ?? options[1]

  return (
    <div className="space-y-5">
      <SectionHeader
        title={t('Action approval')}
        description={t(
          'How new conversations on this computer start. Each conversation can still change it in its composer.',
        )}
      />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <span className="text-[13px] text-main">{selected.description}</span>
        <AppSelect
          value={mode}
          onValueChange={(next) => {
            if (!isMode(next)) return
            saveDefaultPermissionMode(localStorage, next)
            if (next === 'bypass') void inviteToOutsideCheck()
          }}
          options={options}
          ariaLabel={t('Action approval')}
          size="sm"
          className="w-64"
        />
      </div>
    </div>
  )
}
