import { describe, expect, test } from 'bun:test'

import { doesAgain, leavingOf } from './sent-kind'

const call = (tool: string, args: Record<string, unknown>) => {
  const leaving = leavingOf(tool, args)

  return leaving && { ...leaving, tool, args: JSON.stringify(args) }
}
const again = (
  [firstTool, first]: [string, Record<string, unknown>],
  [nextTool, next]: [string, Record<string, unknown>],
) => {
  const [before, after] = [call(firstTool, first), call(nextTool, next)]

  return Boolean(before && after && doesAgain(before, after))
}

describe('what a call puts outside', () => {
  test.each([
    ['send_email', 'send'],
    ['GMAIL_SEND_EMAIL', 'send'],
    ['slack_post_message', 'send'],
    ['whatsapp_reply', 'send'],
    ['publish_post', 'publish'],
    ['otto_publish_now', 'publish'],
    ['pay_invoice', 'pay'],
    ['create_refund', 'pay'],
    ['create_draft', 'draft'],
    ['create_draft_order', 'draft'],
    ['publish_draft', 'publish'],
    ['update_post_and_publish', 'publish'],
    ['finalize_draft_invoice', 'send'],
    ['complete_draft_order', 'pay'],
    ['place_order', 'pay'],
    ['create_subscription', 'pay'],
    ['draft_email', 'draft'],
    ['draft_reply', 'draft'],
    ['order_pizza', 'pay'],
    ['IFOOD_ORDER_FOOD', 'pay'],
    ['uber_eats_order', 'pay'],
    ['new_order', 'pay'],
    ['process_order', 'pay'],
    ['create_event_ticket_order', 'pay'],
    ['place_draft_order', 'pay'],
    ['subscribe_to_plan', 'pay'],
    ['top_up_balance', 'pay'],
    ['book_flight', 'pay'],
    ['reserve_hotel', 'pay'],
    ['book_meeting', 'event'],
    ['post_draft', 'publish'],
    ['post_draft_message', 'send'],
    ['publish_draft_email', 'send'],
    ['create_draft_post', 'draft'],
    ['execute_trade', 'pay'],
    ['topup_balance', 'pay'],
    ['edit_and_send_email', 'send'],
    ['create_webhook_subscription', 'made'],
    ['calendar_create_event', 'event'],
    ['create_issue', 'made'],
    ['update_post', 'made'],
  ])('%s is %s', (tool, kind) => {
    expect(leavingOf(tool, {})?.kind).toBe(kind as never)
  })

  test.each([
    'get_customer',
    'list_posts',
    'search_messages',
    'whoami',
    'otto_delete_draft',
    'order_status',
    'track_order',
    'subscribe_channel',
  ])('%s puts nothing outside', (tool) => {
    expect(leavingOf(tool, {})).toBeUndefined()
  })
})

describe('whether two calls do the same outside', () => {
  test('a message written again to the same address does, by any tool', () => {
    expect(
      again(
        ['send_email', { to: 'ana@acme.test', body: 'Friday.' }],
        ['GMAIL_SEND_EMAIL', { recipient_email: 'Ana <ana@acme.test>', body: 'See you Friday.' }],
      ),
    ).toBe(true)
  })

  test('a message to someone else does not', () => {
    expect(
      again(['send_email', { to: 'ana@acme.test' }], ['send_email', { to: 'rui@acme.test' }]),
    ).toBe(false)
    expect(
      again(
        ['whatsapp_send', { phone: '+55 11 98888-0001' }],
        ['whatsapp_send', { phone: '5511988880002' }],
      ),
    ).toBe(false)
    expect(
      again(
        ['whatsapp_send', { phone: '+55 11 98888-0001' }],
        ['whatsapp_send', { phone: '11988880001' }],
      ),
    ).toBe(true)
  })

  test('a message that does not say where it goes counts as the same', () => {
    expect(
      again(
        ['slack_send', { channel: 'sales', text: 'a' }],
        ['slack_send', { channel: 'C01', text: 'b' }],
      ),
    ).toBe(true)
  })

  test('money and what is published always count, however the second is written', () => {
    expect(
      again(
        ['pay_invoice', { payee: 'Sol', invoice: '4512' }],
        ['pay_invoice', { payee: 'Sol Ltd', invoice: 'NF 4512' }],
      ),
    ).toBe(true)
    expect(
      again(['publish_post', { title: 'Hours' }], ['publish_post', { title: 'New hours' }]),
    ).toBe(true)
  })

  test('what is only created counts when it is the very same call', () => {
    expect(again(['create_issue', { title: 'A' }], ['create_issue', { title: 'A' }])).toBe(true)
    expect(again(['create_issue', { title: 'A' }], ['create_issue', { title: 'B' }])).toBe(false)
  })

  test('a draft does not stand for the message sent from it', () => {
    expect(
      again(['create_draft', { to: 'ana@acme.test' }], ['send_email', { to: 'ana@acme.test' }]),
    ).toBe(false)
  })
})
