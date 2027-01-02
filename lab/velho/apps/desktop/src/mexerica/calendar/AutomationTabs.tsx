import { CalendarCheck, CalendarDays, Repeat } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export type AutomationTab = 'calendar' | 'loops' | 'checks'

export type AvailableTabs = { loopsOn: boolean; checksOn: boolean }

export function AutomationTabs({
  shown,
  loopsOn,
  checksOn,
  onChange,
}: AvailableTabs & { shown: AutomationTab; onChange: (tab: AutomationTab) => void }) {
  if (!loopsOn && !checksOn) return null
  const tabs = [
    { id: 'calendar' as const, icon: CalendarDays, label: t('Calendar') },
    ...(loopsOn ? [{ id: 'loops' as const, icon: Repeat, label: t('Loops') }] : []),
    ...(checksOn
      ? [{ id: 'checks' as const, icon: CalendarCheck, label: t('One-time checks') }]
      : []),
  ]

  return (
    <div role="tablist" aria-label={t('Automations')} className="flex min-w-0 flex-wrap gap-1">
      {tabs.map(({ id, icon: Icon, label }) => (
        <Button
          key={id}
          role="tab"
          aria-selected={shown === id}
          variant="ghost"
          className={shown === id ? 'bg-surface-sunken text-primary' : 'text-secondary'}
          size="sm"
          onClick={() => onChange(id)}
        >
          <Icon aria-hidden className="size-3.5" />
          {label}
        </Button>
      ))}
    </div>
  )
}
