import { t } from '../../i18n'

import { DetailTerm } from './DetailTerm'
import { lambdaStateClass } from './lambda-helpers'
import { formatBytes } from './shared'

import type { AwsLambdaFunctionDetail } from '../../types'

export function LambdaOverviewPanel({ detail }: { detail: AwsLambdaFunctionDetail }) {
  const envEntries = Object.entries(detail.environment)

  return (
    <div className="flex-1 min-h-0 overflow-auto scrollbar-thin px-4 py-3">
      <dl className="grid grid-cols-[140px,1fr] gap-x-4 gap-y-1.5 text-[12px] max-w-3xl">
        <DetailTerm>{t('State')}</DetailTerm>
        <dd className={lambdaStateClass(detail.state)}>
          {detail.state ?? '—'}
          {detail.stateReason ? (
            <span className="text-tertiary"> — {detail.stateReason}</span>
          ) : null}
        </dd>
        <DetailTerm>{t('Last update')}</DetailTerm>
        <dd className="text-secondary">{detail.lastUpdateStatus ?? '—'}</dd>
        <DetailTerm>{t('Runtime|cloud')}</DetailTerm>
        <dd className="font-mono text-secondary">
          {detail.runtime ?? (detail.packageType === 'Image' ? t('container image') : '—')}
          {detail.architectures.length > 0 ? ` · ${detail.architectures.join(', ')}` : ''}
        </dd>
        <DetailTerm>{t('Handler')}</DetailTerm>
        <dd className="font-mono text-secondary">{detail.handler ?? '—'}</dd>
        <DetailTerm>{t('Resources')}</DetailTerm>
        <dd className="text-secondary">
          {detail.memoryMb != null ? t('{n} MB memory', { n: detail.memoryMb }) : '—'}
          {detail.timeoutSec != null ? ` · ${t('{n}s timeout', { n: detail.timeoutSec })}` : ''}
          {detail.ephemeralStorageMb != null
            ? ` · ${t('{n} MB ephemeral', { n: detail.ephemeralStorageMb })}`
            : ''}
        </dd>
        <DetailTerm>{t('Concurrency')}</DetailTerm>
        <dd className="text-secondary">
          {detail.reservedConcurrency != null
            ? t('{n} reserved', { n: detail.reservedConcurrency })
            : t('Unreserved (account pool)')}
        </dd>
        <DetailTerm>{t('Code')}</DetailTerm>
        <dd className="text-secondary">
          {formatBytes(detail.codeSizeBytes)}
          {detail.version ? ` · v${detail.version}` : ''}
          {detail.codeSha256 ? (
            <span className="font-mono text-[11px] text-tertiary break-all">
              {' '}
              · {detail.codeSha256}
            </span>
          ) : null}
        </dd>
        <DetailTerm>ARN</DetailTerm>
        <dd className="font-mono text-secondary break-all">{detail.arn}</dd>
        <DetailTerm>{t('Execution role')}</DetailTerm>
        <dd className="font-mono text-secondary break-all">{detail.roleArn ?? '—'}</dd>
        <DetailTerm>{t('Log group')}</DetailTerm>
        <dd className="font-mono text-secondary break-all">{detail.logGroup}</dd>
        {detail.vpcSubnetIds.length > 0 && (
          <>
            <DetailTerm>VPC</DetailTerm>
            <dd className="font-mono text-secondary break-all">
              {detail.vpcSubnetIds.join(', ')}
              {detail.vpcSecurityGroupIds.length > 0
                ? ` · SG: ${detail.vpcSecurityGroupIds.join(', ')}`
                : ''}
            </dd>
          </>
        )}
        {detail.layers.length > 0 && (
          <>
            <DetailTerm>{t('Layers')}</DetailTerm>
            <dd className="font-mono text-secondary break-all">
              {detail.layers.map((l) => (
                <div key={l}>{l}</div>
              ))}
            </dd>
          </>
        )}
        {detail.description && (
          <>
            <DetailTerm>{t('Description')}</DetailTerm>
            <dd className="text-secondary">{detail.description}</dd>
          </>
        )}
        <DetailTerm>{t('Modified')}</DetailTerm>
        <dd className="text-secondary">{detail.lastModified ?? '—'}</dd>
      </dl>

      <div className="mt-4 max-w-3xl">
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-[11px] text-tertiary uppercase tracking-wider">
            {t('Environment variables')}
          </span>
          <span className="text-[11px] text-tertiary">({envEntries.length})</span>
        </div>
        {envEntries.length === 0 ? (
          <div className="text-[12px] text-tertiary italic">{t('No environment variables.')}</div>
        ) : (
          <div className="border border-line-control rounded bg-surface-sheet divide-y divide-line-control">
            {envEntries.map(([k, v]) => (
              <div
                key={k}
                className="px-2.5 py-1.5 grid grid-cols-[minmax(120px,max-content),1fr] gap-x-4 text-[11.5px] font-mono"
              >
                <span className="text-primary break-all">{k}</span>
                <span className="text-secondary break-all">{v}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
