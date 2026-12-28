// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy } from 'react'

import { useTeamToolPages } from '../../mexerica/shell/team-tool-pages'

import type { ScopeRenderContext, ScopeSectionRenderer } from './context'
import type { ScopeSectionKey } from './sectionDispatch'
import type { ComponentType, LazyExoticComponent } from 'react'

type SectionProps = { ctx: ScopeRenderContext }

function lazySection(
  load: () => Promise<ScopeSectionRenderer>,
): LazyExoticComponent<ComponentType<SectionProps>> {
  return lazy(async () => {
    const render = await load()

    return {
      default: function ScopeSection({ ctx }: SectionProps) {
        return render(ctx) ?? null
      },
    }
  })
}

const FALLBACK = <div className="h-full min-w-0 flex-1" />

const TeamToolPagesSection = ({ ctx }: SectionProps) => useTeamToolPages()?.(ctx) ?? FALLBACK

const SshTerminalSection = lazySection(() =>
  import('./sshTerminalPage').then((m) => m.renderSshTerminalPage),
)
const TeamPagesSection = lazySection(() => import('./teamPages').then((m) => m.renderTeamPages))
const AwsComputeSection = lazySection(() =>
  import('./awsComputePages').then((m) => m.renderAwsComputePages),
)
const AwsObservabilitySection = lazySection(() =>
  import('./awsObservabilityPages').then((m) => m.renderAwsObservabilityPages),
)
const AwsIamStorageSection = lazySection(() =>
  import('./awsIamStoragePages').then((m) => m.renderAwsIamStoragePages),
)
const GcpSection = lazySection(() => import('./gcpPages').then((m) => m.renderGcpPages))
const CloudflareSection = lazySection(() =>
  import('./cloudflarePages').then((m) => m.renderCloudflarePages),
)
const ProviderAccountSection = lazySection(() =>
  import('./providerAccountPages').then((m) => m.renderProviderAccountPages),
)
const IntegrationSection = lazySection(() =>
  import('./integrationPages').then((m) => m.renderIntegrationPages),
)
const ClusterGateSection = lazySection(() =>
  import('./clusterGatePages').then((m) => m.renderClusterGatePages),
)
const ClusterWorkloadSection = lazySection(() =>
  import('./clusterWorkloadPages').then((m) => m.renderClusterWorkloadPages),
)
const ClusterResourceSection = lazySection(() =>
  import('./clusterResourcePages').then((m) => m.renderClusterResourcePages),
)
const ClusterStorageSection = lazySection(() =>
  import('./clusterStoragePages').then((m) => m.renderClusterStoragePages),
)

export function ScopeSectionView({
  section,
  ctx,
}: {
  section: ScopeSectionKey
  ctx: ScopeRenderContext
}) {
  return (
    <Suspense fallback={FALLBACK}>
      {section === 'sshTerminal' && <SshTerminalSection ctx={ctx} />}
      {section === 'teamPages' && <TeamPagesSection ctx={ctx} />}
      {section === 'teamToolPages' && <TeamToolPagesSection ctx={ctx} />}
      {section === 'awsCompute' && <AwsComputeSection ctx={ctx} />}
      {section === 'awsObservability' && <AwsObservabilitySection ctx={ctx} />}
      {section === 'awsIamStorage' && <AwsIamStorageSection ctx={ctx} />}
      {section === 'gcp' && <GcpSection ctx={ctx} />}
      {section === 'cloudflare' && <CloudflareSection ctx={ctx} />}
      {section === 'providerAccount' && <ProviderAccountSection ctx={ctx} />}
      {section === 'integration' && <IntegrationSection ctx={ctx} />}
      {section === 'clusterGate' && <ClusterGateSection ctx={ctx} />}
      {section === 'clusterWorkload' && <ClusterWorkloadSection ctx={ctx} />}
      {section === 'clusterResource' && <ClusterResourceSection ctx={ctx} />}
      {section === 'clusterStorage' && <ClusterStorageSection ctx={ctx} />}
    </Suspense>
  )
}
