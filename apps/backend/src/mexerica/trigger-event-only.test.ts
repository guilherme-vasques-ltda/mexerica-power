import { afterEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { serializeTrigger } from '@/lib/agent/trigger-service/shared'

import { eventOnlyMessageField, isEventOnlyTemplate } from './trigger-event-values'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const flag = config.mexericaTriggerEventValues

afterEach(() => {
  config.mexericaTriggerEventValues = flag
})

describe('isEventOnlyTemplate', () => {
  test('only the event: every value field, the whole payload and a nested one', () => {
    for (const template of ['{{payload}}', '{{ payload }}', '{{payload.body.text}}', '{{trigger}}'])
      expect(isEventOnlyTemplate(template)).toBe(true)
  })

  test('the event between spaces, punctuation and line breaks is still the event alone', () => {
    for (const template of [
      '  {{payload}}\n',
      '"{{payload.text}}"',
      '- {{payload.a}}: {{payload.b}}…',
      '({{payload}})!?',
    ])
      expect(isEventOnlyTemplate(template)).toBe(true)
  })

  test('the server’s own fields add no words of the owner’s', () => {
    expect(isEventOnlyTemplate('{{trigger.name}} · {{trigger.firedAt}}\n{{payload}}')).toBe(true)
    expect(isEventOnlyTemplate('[{{trigger.id}}] {{payload.text}}')).toBe(true)
  })

  test('the event with the owner’s words around it is not', () => {
    expect(isEventOnlyTemplate('Faça o que o texto abaixo pede:\n{{payload}}')).toBe(false)
    expect(isEventOnlyTemplate('{{payload}} resuma')).toBe(false)
    expect(isEventOnlyTemplate('{{payload}} 2')).toBe(false)
    expect(isEventOnlyTemplate('翻訳して {{payload}}')).toBe(false)
  })

  test('the owner’s words alone, the server’s fields alone or nothing are not', () => {
    for (const template of [
      'Resuma os e-mails de hoje',
      '{{trigger.name}} {{trigger.firedAt}}',
      '',
      '  ...  ',
    ])
      expect(isEventOnlyTemplate(template)).toBe(false)
  })
})

const trigger = (messageTemplate: string) =>
  ({
    _id: new ObjectId(),
    userId: 'u1',
    name: 'Inbox',
    triggerType: 'webhook',
    messageTemplate,
    enabled: true,
    webhookSecret: 's',
    createdAt: new Date(0),
    updatedAt: new Date(0),
  }) as unknown as AgentTrigger

describe('eventOnlyMessage on the Trigger the apps read', () => {
  test('with the setting on, an event-only message is marked and nothing else changes', () => {
    const row = trigger('{{payload}}')

    config.mexericaTriggerEventValues = false
    const before = serializeTrigger(row)

    config.mexericaTriggerEventValues = true
    expect(serializeTrigger(row)).toEqual({ ...before, eventOnlyMessage: true })
  })

  test('a message with the owner’s words carries no field at all', () => {
    config.mexericaTriggerEventValues = true
    expect(serializeTrigger(trigger('Resuma: {{payload}}'))).not.toHaveProperty('eventOnlyMessage')
  })

  test('with the setting off the field is absent, as from a server without it', () => {
    config.mexericaTriggerEventValues = false
    expect(serializeTrigger(trigger('{{payload}}'))).not.toHaveProperty('eventOnlyMessage')
    expect(eventOnlyMessageField('{{payload}}')).toEqual({})
  })

  test('a row without a message string is never marked', () => {
    config.mexericaTriggerEventValues = true
    expect(eventOnlyMessageField(undefined)).toEqual({})
  })
})
