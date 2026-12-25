import { useReportVisibleError } from '../components/VisibleErrorReporter'
import { t } from '../i18n'

export function CenteredError({ message, surface }: { message: string; surface: string }) {
  useReportVisibleError(message, surface)

  return (
    <div className="flex-1 flex items-center justify-center px-4">
      <div className="text-error text-[12.5px] max-w-lg text-center whitespace-pre-wrap">
        {message}
      </div>
    </div>
  )
}

export function CenteredLoading({ label = t('Loading…') }: { label?: string }) {
  return (
    <div className="flex-1 flex items-center justify-center text-tertiary text-[12.5px]">
      {label}
    </div>
  )
}
