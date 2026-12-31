import { MessageResponse } from '../../components/agent/MessageResponse'
import { useCodeFences } from '../code-detect/preference'

/** What the studio sent with a request, folded under it. */
export function RequestDetails({ summary, header }: { summary: string; header: string }) {
  const withCodeFences = useCodeFences()

  return (
    <details className="mt-1 max-w-full text-xs">
      <summary className="cursor-pointer">{summary}</summary>
      <MessageResponse className="mt-2">{withCodeFences(header)}</MessageResponse>
    </details>
  )
}
