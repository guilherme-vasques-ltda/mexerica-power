import { config } from '@/config'

import { cloudSaleWiring } from '../cloud-sale-simulator/wiring'
import { billingActionOperations } from './billing-act'
import { isRecordId } from './profiles'
import { billingCustomer } from './billing-detail'
import { billingPayments, billingPlans, PAYMENT_GROUPS } from './billing-lists'
import { BILLING_STATES, billingCustomers, billingSummary } from './billing-data'

import type { Operation, OperationResult } from './operations'
import type { SalePaymentGroup, SalePaymentList, SalePorts } from '../cloud-checkout/ports'
import type { BillingActionDeps } from './billing-act'

export type BillingDeps = BillingActionDeps & { termHmac?: (term: string) => string }

const invalid = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })
const unavailable: OperationResult = {
  status: 503,
  body: { error: { code: 'provider_unavailable' } },
}
const missing: OperationResult = { status: 404, body: { error: { code: 'not_found' } } }

const invalidCursor = (error: unknown) =>
  error instanceof Error && error.message === 'Invalid billing cursor'

function enabled(deps?: BillingDeps) {
  return deps?.enabled?.() ?? config.mexericaCloudSale.mode === 'simulated'
}

function ports(deps?: BillingDeps) {
  return deps?.ports?.() ?? cloudSaleWiring().simulator.ports
}

export function billingOperations(deps?: BillingDeps): Record<string, Operation> {
  return {
    ...billingActionOperations({
      enabled: () => enabled(deps),
      ports: () => ports(deps),
      keepMs: () => deps?.keepMs?.() ?? cloudSaleWiring().simulator.keepMs,
      ask: deps?.ask,
      take: deps?.take,
    }),
    'POST /v1/billing/summary': {
      action: 'billing.summary.read',
      capability: 'billing.read',
      limit: 'read',
      recordFirst: true,
      async run({ now }) {
        if (!enabled(deps)) return missing

        return { body: await billingSummary(now) }
      },
    },
    'POST /v1/billing/customers': {
      action: 'billing.customers.search',
      capability: 'billing.read',
      limit: 'search',
      async run({ body }) {
        if (!enabled(deps)) return missing
        const search = body.search
        const state = body.state
        const limit = body.limit ?? 50
        const cursor = body.cursor

        if (
          (search !== undefined &&
            (typeof search !== 'string' || !search.trim() || search.trim().length > 254)) ||
          (state !== undefined &&
            (typeof state !== 'string' ||
              !BILLING_STATES.includes(state as (typeof BILLING_STATES)[number]))) ||
          typeof limit !== 'number' ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > 100 ||
          (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 2048))
        )
          return invalid('invalid_filter')
        try {
          return {
            body: await billingCustomers({
              ...(typeof search === 'string' ? { search: search.trim() } : {}),
              ...(typeof state === 'string'
                ? { state: state as (typeof BILLING_STATES)[number] }
                : {}),
              limit,
              ...(typeof cursor === 'string' ? { cursor } : {}),
            }),
            ...(typeof search === 'string' && deps?.termHmac
              ? { termHmac: deps.termHmac(search) }
              : {}),
          }
        } catch (error) {
          if (invalidCursor(error)) return invalid('invalid_cursor')
          throw error
        }
      },
    },
    'POST /v1/billing/payments': {
      action: 'billing.payments.read',
      capability: 'billing.read',
      limit: 'read',
      recordFirst: true,
      async run({ body: { group, cursor } }) {
        if (!enabled(deps)) return missing
        if (group !== undefined && !PAYMENT_GROUPS.includes(group as SalePaymentGroup))
          return invalid('invalid_filter')
        if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 2048))
          return invalid('invalid_cursor')
        let page: SalePaymentList | undefined

        try {
          page = await ports(deps).allPayments?.({
            group: group as SalePaymentGroup | undefined,
            cursor,
          })
        } catch (error) {
          return invalidCursor(error) ? invalid('invalid_cursor') : unavailable
        }

        return page ? { body: await billingPayments(page) } : unavailable
      },
    },
    'POST /v1/billing/plans': {
      action: 'billing.plans.read',
      capability: 'billing.read',
      limit: 'read',
      recordFirst: true,
      async run() {
        if (!enabled(deps)) return missing
        const offers = await ports(deps)
          .offers?.()
          .catch(() => null)

        return offers ? { body: await billingPlans(offers) } : unavailable
      },
    },
    'POST /v1/billing/customer': {
      action: 'billing.customer.read',
      capability: 'billing.read',
      limit: 'read',
      recordFirst: true,
      target: (body) => (isRecordId(body.teamId) ? { kind: 'team', id: body.teamId } : undefined),
      async run({ body, now }) {
        if (!enabled(deps)) return missing
        if (!isRecordId(body.teamId) || typeof body.purchaseId !== 'string')
          return invalid('invalid_customer')
        if (
          body.paymentsCursor !== undefined &&
          (typeof body.paymentsCursor !== 'string' || body.paymentsCursor.length > 2048)
        )
          return invalid('invalid_cursor')
        const customer = await billingCustomer({
          teamId: body.teamId,
          purchaseId: body.purchaseId,
          ports: ports(deps),
          now,
          ...(typeof body.paymentsCursor === 'string'
            ? { paymentsCursor: body.paymentsCursor }
            : {}),
        })

        return customer ? { body: customer } : missing
      },
    },
  }
}
