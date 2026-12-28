import { useEffect, useState } from 'react'

import { api } from '../../api'
import { useRequiredKubeContext } from '../../hooks/useKubeContext'
import { t } from '../../i18n'

import { record, records, text } from './overview-values'
import { ResourceButton } from './ResourceButton'
import { Field, Section } from './shared'

import type { UnknownRecord } from './overview-values'
import type { DetailTarget } from './target'

export function ServiceOverview({
  target,
  spec,
  namespace,
  onNavigate,
}: {
  target: DetailTarget
  spec: UnknownRecord
  namespace: string | null
  onNavigate?: (target: DetailTarget) => void
}) {
  const context = useRequiredKubeContext()
  const [sliceNames, setSliceNames] = useState<string[]>([])

  useEffect(() => {
    if (!namespace) return
    let cancelled = false

    api
      .listEndpointSlices(context, namespace)
      .then((slices) => {
        if (!cancelled) {
          setSliceNames(
            slices.filter((slice) => slice.service_name === target.name).map((slice) => slice.name),
          )
        }
      })
      .catch(() => {
        if (!cancelled) setSliceNames([])
      })

    return () => {
      cancelled = true
    }
  }, [context, namespace, target.name])

  return (
    <div className="space-y-5 p-6">
      <Section>
        <Field label={t('Type')} value={text(spec.type, 'ClusterIP')} />
        <Field label={t('Cluster IP')} value={text(spec.clusterIP)} />
        <Field label={t('Selector')} value={JSON.stringify(record(spec.selector))} />
        <Field label={t('Traffic policy')} value={text(spec.externalTrafficPolicy)} />
      </Section>
      <div>
        <div className="mb-2 text-[11.5px] uppercase tracking-wider text-tertiary">
          {t('Endpoint slices')}
        </div>
        <div className="flex flex-wrap gap-2">
          {sliceNames.length > 0
            ? sliceNames.map((name) => (
                <ResourceButton
                  key={name}
                  label={`EndpointSlice/${name}`}
                  target={{ kind: 'EndpointSlice', namespace, name }}
                  onNavigate={onNavigate}
                />
              ))
            : '-'}
        </div>
      </div>
      <div>
        <div className="mb-2 text-[11.5px] uppercase tracking-wider text-tertiary">
          {t('Ports')}
        </div>
        <div className="divide-y divide-line-control rounded-md border border-line-control">
          {records(spec.ports).map((port, index) => (
            <div key={String(index)} className="grid grid-cols-4 gap-3 px-4 py-3 text-[12.5px]">
              <Field label={t('Name')} value={text(port.name)} />
              <Field label={t('Port')} value={text(port.port)} />
              <Field label={t('Target port')} value={text(port.targetPort)} />
              <Field label={t('Protocol')} value={text(port.protocol, 'TCP')} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
