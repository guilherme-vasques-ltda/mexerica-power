import type {
  CreditLevel,
  PaymentState,
  PlanAudience,
  PlanInterval,
  PlanKind,
  PlanSummary,
} from '../../src/mexerica/billing'

const paymentStates: readonly PaymentState[] = ['active', 'payment_due', 'suspended', 'ending']
const creditLevels: readonly CreditLevel[] = ['normal', 'low', 'very_low', 'empty']

export function billingFixture(params: URLSearchParams) {
  const currency = params.get('currency') === 'USD' ? 'USD' : 'BRL'
  const paymentState = paymentStates.find((state) => state === params.get('status')) ?? 'active'
  const creditLevel = creditLevels.find((level) => level === params.get('credits')) ?? 'normal'
  const audience = (params.get('audience') === 'business' ? 'business' : 'personal') as PlanAudience
  const plan = (params.get('plan') === 'cloud_ai' ? 'cloud_ai' : 'cloud') as PlanKind
  const interval = (params.get('interval') === 'year' ? 'year' : 'month') as PlanInterval
  const quote = currency === 'USD' ? { amount: 18.75, currency } : { amount: 89.4, currency }
  const updatedQuote =
    currency === 'USD' ? { amount: 21.25, currency } : { amount: 101.6, currency }
  const addPersonQuote =
    currency === 'USD' ? { amount: 6.25, currency } : { amount: 32.8, currency }
  const monthlyLimit = params.get('limit') === 'small' ? 'small' : null
  const planSummary: PlanSummary = {
    audience: 'business',
    plan: 'cloud_ai',
    interval: 'month',
    paidSeats: 4,
    monthlyCreditsPerSeat: 500,
    periodStart: '2030-01-01',
    periodEnd: '2030-02-01',
    status: paymentState === 'active' ? 'active' : paymentState === 'ending' ? 'ended' : 'grace',
    paymentState,
    seatsUsed: 4,
    credits:
      creditLevel === 'empty'
        ? { monthly: 0, purchased: 0 }
        : creditLevel === 'very_low'
          ? { monthly: 4, purchased: 2 }
          : creditLevel === 'low'
            ? { monthly: 24, purchased: 6 }
            : { monthly: 180, purchased: 45 },
  }

  return {
    screen: params.get('screen') ?? 'choose',
    isAdmin: params.get('role') !== 'member',
    currency,
    audience,
    plan,
    interval,
    paidSeats: 3,
    quote: params.get('quote') === 'loading' ? null : quote,
    updatedQuote,
    addPersonQuote: params.get('quote') === 'loading' ? null : addPersonQuote,
    planSummary,
    creditLevel,
    packs: [
      {
        id: 'citrus-100',
        credits: 100,
        quote: { amount: currency === 'USD' ? 3.25 : 16.4, currency },
      },
      {
        id: 'citrus-500',
        credits: 500,
        quote: { amount: currency === 'USD' ? 13.5 : 68.2, currency },
      },
      {
        id: 'citrus-1200',
        credits: 1200,
        quote: { amount: currency === 'USD' ? 28.75 : 145.9, currency },
      },
    ],
    monthlyLimit,
    limitOptions: [
      { value: 'small', quote: { amount: currency === 'USD' ? 20 : 100, currency } },
      { value: 'large', quote: { amount: currency === 'USD' ? 50 : 250, currency } },
    ],
    teamName: 'Equipe Tangerina Demo',
    people: ['Pessoa Alfa', 'Pessoa Beta', 'Pessoa Gama'],
  }
}
