import { t } from '../../i18n'
import { PluginPlanCard } from '../plugins/PlanCard'
import { usePlugins } from '../plugins/queries'

import { plansFor } from './model'

/** Work sent from Mexerica keeps today's card: an instruction, a stop or a continue is proposed
 *  there and only goes out once the person confirms it. Anything else is acted on in Capy. */
export function CapyTaskActions({
  teamId,
  connectionId,
  threadId,
}: {
  teamId: string
  connectionId: string
  threadId: string
}) {
  const plugins = usePlugins(teamId)
  const snapshot = plugins.data
  const plans = snapshot ? plansFor(snapshot.plans, connectionId, threadId) : []

  if (!plans.length)
    return (
      <p className="text-xs text-tertiary">
        {t('Read from the linked Capy project. To act on it, open it in Capy.')}
      </p>
    )

  return (
    <section className="space-y-3">
      <h3 className="font-medium">{t('Sent from Mexerica')}</h3>
      {plans.map((plan) => (
        <PluginPlanCard
          key={`${plan.id}:${plan.revision}`}
          plan={plan}
          destinations={snapshot?.destinations ?? []}
          busy={plugins.mutation.isPending}
          onOperation={plugins.mutation.mutateAsync}
        />
      ))}
    </section>
  )
}
