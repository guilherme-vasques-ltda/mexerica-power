import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setSidebarStatusCounters, useSidebarStatusCounters } from '../home/sidebarStatusPreference'

/** Appearance group: whether the sidebar shows its waiting and failed counters. */
export function SidebarCountersPreference() {
  const shown = useSidebarStatusCounters()
  const description = t('Shows how many conversations wait for you and how many failed.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{t('Sidebar')}</legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={shown} onChange={setSidebarStatusCounters} />
      </div>
    </fieldset>
  )
}
