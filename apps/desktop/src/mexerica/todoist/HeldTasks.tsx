import { t } from '../../i18n'

import { todoistHeldText } from './copy'

import type { TodoistHeld } from '../../../shared/mexerica/todoist'

/** The tasks the sync leaves alone, each with its reason. */
export function HeldTasks({ held }: { held: TodoistHeld[] }) {
  if (held.length === 0) return null

  return (
    <details className="text-[12.5px] text-secondary">
      <summary className="cursor-pointer text-main">
        {t('Left out of the sync: {n}', { n: held.length })}
      </summary>
      <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto scrollbar-thin">
        {held.map((each, at) => (
          <li key={`${String(at)}-${each.title}`} className="break-words">
            {each.title} · {todoistHeldText(each.reason)}
          </li>
        ))}
      </ul>
    </details>
  )
}
