// Voice input for a team without a subscription (#4136): the backend refuses the
// recording, and the app says why and where to subscribe instead of "failed".
import { billingStub } from './billing-stub.ts'
import { artifacts } from './processes.ts'
import { newTask } from './ui.ts'

import type { Scenario } from './ui.ts'

export const voiceScenarios: Scenario[] = [
  {
    name: 'voice input without a subscription offers Subscribe, then stops asking to record',
    // The refused recording, and Billing asking for a cloud sale this server does not have: the app hides it.
    expected:
      /^(?=.*"event":"http.request")(?:(?=.*"method":"POST")(?=.*"path":"\/teams\/[a-f0-9]{24}\/voice-transcriptions")(?=.*"status":402)(?=.*"error_code":"subscription_required")|(?=.*"method":"GET")(?=.*"path":"\/teams\/[a-f0-9]{24}\/mexerica-cloud")(?=.*"status":404)(?=.*"error_code":"route_not_found"))/,
    run: async (page) => {
      const consent = await page.evaluate(() => window.api.authAIConsent())
      const unexpectedBilling = billingStub.unexpected

      // The CI machine has no microphone: a tone stands in for one, and counts its opens.
      const mic = await page.evaluateHandle(() => {
        const original = navigator.mediaDevices.getUserMedia
        const contexts: AudioContext[] = []
        let opens = 0

        navigator.mediaDevices.getUserMedia = async () => {
          opens++
          const context = new AudioContext()

          contexts.push(context)
          const tone = context.createOscillator()
          const out = context.createMediaStreamDestination()

          tone.connect(out)
          tone.start()

          return out.stream
        }

        return {
          opens: () => opens,
          restore: async () => {
            navigator.mediaDevices.getUserMedia = original
            await Promise.all(contexts.map((context) => context.close()))
          },
        }
      })

      try {
        if (!consent.accepted) await page.evaluate(() => window.api.authSetAIConsent(true))
        await newTask(page)
        await page.getByRole('button', { name: 'Voice input' }).last().click()
        await page.getByRole('group', { name: 'Recording voice input' }).waitFor()
        await page.waitForTimeout(1500)
        await page.getByRole('button', { name: 'Stop and insert text' }).click()
        await page
          .getByText('Voice input needs a subscription')
          .filter({ visible: true })
          .first()
          .waitFor()
        await page
          .getByText("Your team doesn't have a subscription yet.")
          .filter({ visible: true })
          .first()
          .waitFor()
        if ((await page.getByText('Voice input failed').count()) > 0)
          throw new Error('The refusal still reads as a failure')
        await page.screenshot({ path: `${artifacts}/voice-subscription-toast.png` })

        // The toast's own Subscribe, not another on the page.
        const toasts = page.getByRole('region', { name: 'Notifications' })

        const notice = page.getByText('Voice input needs a subscription')

        await toasts.getByText('Subscribe', { exact: true }).click()
        const billing = page.getByRole('heading', { name: 'Billing', exact: true })

        await billing.waitFor()
        await notice.first().waitFor({ state: 'hidden' })
        await page.screenshot({ path: `${artifacts}/voice-subscription-billing.png` })
        await page.keyboard.press('Escape')
        await billing.waitFor({ state: 'hidden' })

        // Now the app knows: the next press reads the plan and says so before any recording starts.
        await page.getByRole('button', { name: 'Voice input' }).last().click()
        await notice.first().waitFor()
        if ((await page.getByRole('group', { name: 'Recording voice input' }).count()) > 0)
          throw new Error('A second recording started for a team the app knows cannot transcribe')
        const opens = await mic.evaluate((state) => state.opens())

        if (opens !== 1) throw new Error(`The microphone opened ${String(opens)} times, not once`)
        if (billingStub.unexpected !== unexpectedBilling)
          throw new Error('Billing made an unexpected request to the test service')
      } finally {
        try {
          await mic.evaluate((state) => state.restore())
          await mic.dispose()
        } finally {
          if (!consent.accepted) await page.evaluate(() => window.api.authSetAIConsent(false))
        }
      }
    },
  },
]
