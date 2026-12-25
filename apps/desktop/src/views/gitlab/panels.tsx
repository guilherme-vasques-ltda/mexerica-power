import { useReportVisibleError } from '../../components/VisibleErrorReporter'
import { CenteredError, CenteredLoading } from '../CenteredPanels'

export function ErrorPanel({ message }: { message: string }) {
  useReportVisibleError(message, 'gitlab_error_panel')

  return <CenteredError message={message} />
}

export function LoadingPanel() {
  return <CenteredLoading label="Loading…" />
}
