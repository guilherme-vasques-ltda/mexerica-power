import { CenteredError, CenteredLoading } from '../CenteredPanels'

export function ErrorPanel({ message }: { message: string }) {
  return <CenteredError message={message} surface="gitlab_error_panel" />
}

export function LoadingPanel() {
  return <CenteredLoading />
}
