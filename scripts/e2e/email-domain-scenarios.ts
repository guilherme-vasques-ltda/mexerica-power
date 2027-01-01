// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An admin on a public email provider only sees the domain section when there is a domain to revoke.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { client, joinAsAdmin, must } from './binding-access-scenarios.ts'
import { startDesktop } from './desktop.ts'
import { artifacts } from './processes.ts'
import { openFromSearch } from './ui.ts'

import type { Client } from './binding-access-scenarios.ts'
import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

/** What the team JSON says of the viewer's email domain. */
async function viewerDomainPublic(stack: Stack, as: Client) {
  const team = (await as('GET', `/teams/${stack.teamId}`)).body as {
    viewerEmailDomainPublic?: boolean
  }

  return team.viewerEmailDomainPublic
}

/** The app asks a new account for both documents before anything else. */
async function acceptLegalDocuments(as: Client) {
  const { version } = (await as('GET', '/auth/legal-consent')).body as { version: string }
  const accepted = { version, accepted: true }
  const saved = await as('PUT', '/auth/legal-consent', { terms: accepted, privacy: accepted })

  must(saved.status === 200, `both documents to be accepted, got ${String(saved.status)}`)
}

async function openTeamGeneral(page: Page) {
  await openFromSearch(page, 'Team settings')
  await page.getByText("Manage your team's name and icon.", { exact: true }).waitFor()
  const more = page.getByRole('button', { name: 'Show more options', exact: true })

  if (await more.isVisible()) await more.click()
}

/** A light capture of the row, the theme put back after. */
async function capture(page: Page, name: string) {
  const theme = await page.evaluate(() => document.documentElement.className)

  await page.evaluate(() => {
    document.documentElement.classList.remove('dark')
    document.documentElement.classList.add('light')
  })
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(artifacts, `email-domain-${name}-light.png`) })
  await page.evaluate((previous) => {
    document.documentElement.className = previous
  }, theme)
}

export const emailDomainScenarios: Scenario[] = [
  {
    name: 'team settings hides the empty domain section for a public-provider admin only',
    run: async (page, stack) => {
      const owner = client(stack.apiUrl, stack.token)

      must((await viewerDomainPublic(stack, owner)) === false, 'example.com to be no public domain')
      await openTeamGeneral(page)
      const company = page.getByRole('switch', { name: 'Enable domain discovery' })

      await page.getByText('Your email domain, taken from your account.', { exact: true }).waitFor()
      await company.scrollIntoViewIfNeeded()
      must(await company.isEnabled(), 'the company-domain admin to have the switch enabled')
      await capture(page, 'company-admin')
      await page.getByRole('button', { name: 'Back to app' }).click()

      const gmail = await joinAsAdmin(stack, owner, `e2e-public-${String(Date.now())}@gmail.com`)

      must((await viewerDomainPublic(stack, gmail.member)) === true, 'gmail.com to be public')
      await acceptLegalDocuments(gmail.member)
      const signIn = join(artifacts, 'sign-in-gmail-admin')

      mkdirSync(signIn, { recursive: true })
      writeFileSync(
        join(signIn, 'desktop.yaml'),
        `api: ${stack.apiUrl}\ntoken: ${gmail.token}\nuserInfo:\n  id: ${gmail.memberId}\n`,
        { mode: 0o600 },
      )
      const theirs = await startDesktop(stack.apiUrl, { name: 'gmail-admin' })

      theirs.page.setDefaultTimeout(30_000)
      // An account already signed in as the app first starts is told what each version changed.
      // Closed before anything is opened: arriving with Search, it takes Search's place.
      const news = theirs.page.getByRole('dialog', { name: /^What's new in Mexerica/ })

      try {
        const told = await news.waitFor({ timeout: 15_000 }).then(
          () => true,
          () => false,
        )

        if (told) await news.getByRole('button', { name: 'Close modal' }).click()
        await openTeamGeneral(theirs.page)
        await theirs.page.getByText('Team code', { exact: true }).waitFor()
        must(
          (await theirs.page.getByRole('heading', { name: 'Allowed email domains' }).count()) === 0,
          'no domain section for the public-provider admin when no domain is enabled',
        )
        await capture(theirs.page, 'gmail-admin')
      } finally {
        await theirs.stop()
      }
      // The gmail.com admin leaves the team, so the scenarios after this one see it as before.
      const left = await owner('DELETE', `/teams/${stack.teamId}/members/${gmail.memberId}`)

      must(left.status < 300, `the gmail.com admin to leave the team, got ${String(left.status)}`)
    },
  },
]
