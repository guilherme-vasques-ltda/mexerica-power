import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setSidebarStatusCounters, useSidebarStatusCounters } from '../home/sidebarStatusPreference'

/** Appearance row: whether the sidebar shows its waiting and failed counters. */
export function SidebarCountersPreference() {
  const shown = useSidebarStatusCounters()
  const label = t('Show counters in the sidebar')

  return (
    <div className="mt-6 flex items-center justify-between gap-4 border-t border-line-control/60 pt-5">
      <span className="text-[13px] text-main">{label}</span>
      <Switch label={label} checked={shown} onChange={setSidebarStatusCounters} />
    </div>
  )
}
