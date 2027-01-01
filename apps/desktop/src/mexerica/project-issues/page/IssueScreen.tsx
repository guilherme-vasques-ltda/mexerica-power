// The page of an issue over the list, with the notices that hold for both.
import { Banners } from '../Banners'

import { IssuePage } from './IssuePage'

import type { IssuePageProps } from './IssuePage'
import type { useTrail } from './useTrail'

export function IssueScreen({
  trail,
  offline,
  readOnly,
  byRole,
  ...page
}: Pick<
  IssuePageProps,
  'issueId' | 'order' | 'writes' | 'onGo' | 'onCreate' | 'onHelp' | 'onOpenTask'
> & {
  trail: ReturnType<typeof useTrail>
  offline: boolean
  readOnly: boolean
  byRole: boolean
}) {
  return (
    <div className="absolute inset-0 flex flex-col">
      <IssuePage
        key={page.issueId}
        {...page}
        notice={
          <Banners
            offline={offline}
            stale={false}
            readOnly={readOnly}
            byRole={byRole}
            tasks={[]}
            issues={[]}
            viewer={null}
            saving={false}
            onConsent={() => {}}
            onRetry={() => {}}
            onChoose={() => {}}
          />
        }
        spots={trail.spots}
        backTo={trail.backTo}
        onBack={trail.back}
        onOpen={(id, spot) =>
          trail.open({ id: page.issueId, identifier: spot.from ?? '' }, id, spot)
        }
      />
    </div>
  )
}
