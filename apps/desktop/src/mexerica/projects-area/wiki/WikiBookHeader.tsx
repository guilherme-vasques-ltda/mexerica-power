// The book's index header: back to the project, the fruit and the project's name.
import { ArrowLeft } from 'lucide-react'

import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'

import { Gomo } from './WikiGlyphs'

export function WikiBookHeader({
  projectName,
  onBack,
}: {
  projectName?: string
  onBack: () => void
}) {
  return (
    <div className="flex h-12 items-center gap-2 pe-2">
      <IconButton
        label={t('Back to project')}
        size="lg"
        icon={<ArrowLeft aria-hidden className="rtl:rotate-180" />}
        onClick={onBack}
      />
      <Gomo size={24} />
      <div className="min-w-0 flex-1">
        <strong className="block truncate text-[13px] leading-tight font-semibold text-primary">
          {projectName}
        </strong>
        <small className="block text-[12px] leading-tight text-secondary">Wiki</small>
      </div>
    </div>
  )
}
