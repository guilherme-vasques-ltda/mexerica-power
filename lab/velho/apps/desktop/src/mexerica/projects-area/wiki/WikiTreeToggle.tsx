// The arrow that opens or closes a page's own pages in the index.
import { ChevronRight } from 'lucide-react'

import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'

export function WikiTreeToggle({
  title,
  expanded,
  onToggle,
}: {
  title: string
  expanded: boolean
  onToggle: () => void
}) {
  return (
    <IconButton
      label={expanded ? t('Close {title}', { title }) : t('Open {title}', { title })}
      aria-expanded={expanded}
      tabIndex={-1}
      size="md"
      className="[&_svg]:size-3.5"
      icon={
        <ChevronRight
          aria-hidden
          className={
            expanded
              ? 'rotate-90 transition-transform duration-150 motion-reduce:transition-none'
              : 'transition-transform duration-150 rtl:rotate-180 motion-reduce:transition-none'
          }
        />
      }
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
        event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="treeitem"]')?.focus()
      }}
    />
  )
}
