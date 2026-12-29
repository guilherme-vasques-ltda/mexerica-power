import { useLayoutEffect, useRef, useState } from 'react'

/** Leave the arrows to text and code readers in a tool approval. */
export function readsApprovalDetails(target: Element | null): boolean {
  return Boolean(
    target?.closest?.(
      '[data-approval-details], [data-approval-scroll], [data-tool-risk] [tabindex="0"]',
    ),
  )
}

type Layout = { detailsHeight?: number; pageScroll?: true }

/** Cap the details only if there is room for two lines after the rest of the card. */
export function useApprovalScroll(active: boolean) {
  const viewport = useRef<HTMLDivElement>(null)
  const article = useRef<HTMLElement>(null)
  const details = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<Layout>({})

  useLayoutEffect(() => {
    const area = viewport.current!
    const card = article.current!
    const body = details.current
    const size = () => {
      const height = area.clientHeight
      const available = height - card.offsetHeight + (body?.offsetHeight ?? 0)
      const twoLines = body ? 2 * Number.parseFloat(window.getComputedStyle(body).lineHeight) : 0
      const next: Layout =
        body && body.scrollHeight > available && available >= twoLines
          ? { detailsHeight: available }
          : card.offsetHeight > height
            ? { pageScroll: true }
            : {}

      setLayout((current) =>
        current.detailsHeight === next.detailsHeight && current.pageScroll === next.pageScroll
          ? current
          : next,
      )
    }
    const observer = new ResizeObserver(size)

    observer.observe(area)
    observer.observe(card)
    if (body?.firstElementChild) observer.observe(body.firstElementChild)
    size()

    return () => observer.disconnect()
  }, [active])

  return { viewport, article, details, ...layout }
}
