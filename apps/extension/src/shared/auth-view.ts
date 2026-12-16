// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MexericaApiError, MexericaClient } from '../api/mexerica-client'
import { t } from './i18n'
import { createBrandWordmark, ICONS } from './icons'
import { normalizeServerUrl } from './protocol'
import { DEFAULT_SERVER_URL, saveAuth, saveSettings } from './storage'

import type { SocialProviderOption } from '../api/mexerica-client'
import type { StoredAuth } from './storage'

export type AuthViewOptions = {
  container: HTMLElement
  serverUrl: string
  showWordmark?: boolean
  heading?: string
  subtitle?: string
  initialError?: string
  onAuthenticated: (auth: StoredAuth) => void | Promise<void>
}

/**
 * Unified Mexerica account sign-in component shared by Onboarding, Settings, and Side Panel.
 * Mirrors Mexerica Desktop's LoginView: 1-click official social login (Google/Apple) +
 * 6-digit email verification code + automatic 2FA step. Self-host URL stays tucked away.
 */
export function mountMexericaAuthView(opts: AuthViewOptions): void {
  const { container } = opts
  let currentServer = opts.serverUrl || DEFAULT_SERVER_URL
  let persistedServer = opts.serverUrl || DEFAULT_SERVER_URL
  let step: 'start' | 'code' | 'mfa' = 'start'
  let emailValue = ''
  let passwordValue = ''
  let pendingMfaToken = ''
  let busy = false
  let errorText = opts.initialError ?? ''
  let socialProviders: SocialProviderOption[] = []

  const root = document.createElement('div')

  root.className = 'mx-auth'
  container.replaceChildren(root)

  async function probeProviders(): Promise<void> {
    if (!chrome.identity?.launchWebAuthFlow) {
      socialProviders = []
      render()

      return
    }
    const found = await MexericaClient.listSocialProviders(currentServer).catch(() => [])

    socialProviders = found
    if (step === 'start') render()
  }

  async function finishSignIn(attempt: () => Promise<StoredAuth>): Promise<void> {
    busy = true
    errorText = ''
    render()
    try {
      const session = await attempt()

      if (currentServer !== persistedServer) {
        await saveSettings({ serverUrl: currentServer })
        persistedServer = currentServer
      }
      await saveAuth(session)
      await opts.onAuthenticated(session)
    } catch (err) {
      if (
        err instanceof MexericaApiError &&
        err.code === 'mfa_required' &&
        typeof err.details?.mfaToken === 'string'
      ) {
        pendingMfaToken = err.details.mfaToken
        step = 'mfa'
        busy = false
        render()

        return
      }
      errorText = err instanceof Error ? err.message : String(err)
      busy = false
      render()
    }
  }

  function render(): void {
    root.replaceChildren()

    if (opts.showWordmark) {
      const brand = document.createElement('div')

      brand.className = 'mx-auth-brand'
      brand.appendChild(createBrandWordmark(30))
      root.appendChild(brand)
    }

    if (opts.heading) {
      const h = document.createElement('h2')

      h.className = 'mx-auth-title'
      h.textContent = opts.heading
      root.appendChild(h)
    }

    if (opts.subtitle) {
      const sub = document.createElement('p')

      sub.className = 'mx-auth-sub'
      sub.textContent = opts.subtitle
      root.appendChild(sub)
    }

    if (step === 'start') {
      if (socialProviders.length > 0) {
        const socialWrap = document.createElement('div')

        socialWrap.className = 'mx-auth-social'
        for (const p of socialProviders) {
          const btn = document.createElement('button')

          btn.type = 'button'
          btn.className = 'mx-btn mx-btn-social'
          btn.disabled = busy

          const left = document.createElement('span')

          left.className = 'mx-btn-social-left'
          const iconSpan = document.createElement('span')

          iconSpan.className = 'mx-icon'
          iconSpan.innerHTML =
            p.provider === 'google'
              ? ICONS.google
              : p.provider === 'apple'
                ? ICONS.apple
                : ICONS.key
          const lbl = document.createElement('span')

          lbl.textContent = t('continueWithProvider', { provider: p.name })
          left.append(iconSpan, lbl)

          const arrow = document.createElement('span')

          arrow.className = 'mx-icon mx-social-arrow'
          arrow.innerHTML = ICONS.arrowRight
          btn.append(left, arrow)

          btn.addEventListener('click', () => {
            void finishSignIn(() =>
              MexericaClient.signInWithSocialProvider(currentServer, p.provider),
            )
          })
          socialWrap.appendChild(btn)
        }
        root.appendChild(socialWrap)

        const divider = document.createElement('div')

        divider.className = 'mx-auth-divider'
        const lineL = document.createElement('span')
        const mid = document.createElement('span')

        mid.className = 'mx-auth-divider-label'
        mid.textContent = t('or')
        const lineR = document.createElement('span')

        divider.append(lineL, mid, lineR)
        root.appendChild(divider)
      }

      const form = document.createElement('form')

      form.className = 'mx-auth-form'
      const emailInput = document.createElement('input')

      emailInput.type = 'email'
      emailInput.className = 'mx-input'
      emailInput.placeholder = t('emailPlaceholder')
      emailInput.autocomplete = 'email'
      emailInput.required = true
      emailInput.value = emailValue
      emailInput.disabled = busy
      emailInput.addEventListener('input', () => {
        emailValue = emailInput.value
      })

      const hint = document.createElement('p')

      hint.className = 'mx-auth-hint'
      hint.textContent = t('emailHint')

      const submitBtn = document.createElement('button')

      submitBtn.type = 'submit'
      submitBtn.className =
        socialProviders.length > 0
          ? 'mx-btn mx-btn-secondary mx-full'
          : 'mx-btn mx-btn-primary mx-full'
      submitBtn.disabled = busy
      submitBtn.textContent = busy ? t('sendingCode') : t('continueWithEmail')

      form.append(emailInput, hint, submitBtn)
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault()
        const email = emailInput.value.trim()

        if (!email || busy) return
        emailValue = email
        busy = true
        errorText = ''
        render()
        try {
          if (currentServer !== persistedServer) {
            await saveSettings({ serverUrl: currentServer })
            persistedServer = currentServer
          }
          await MexericaClient.requestEmailOtp(currentServer, email)
          step = 'code'
        } catch (err) {
          errorText = err instanceof Error ? err.message : String(err)
        } finally {
          busy = false
          render()
        }
      })
      root.appendChild(form)
    } else if (step === 'code') {
      const form = document.createElement('form')

      form.className = 'mx-auth-form'
      const prompt = document.createElement('p')

      prompt.className = 'mx-auth-prompt'
      prompt.textContent = t('codePrompt', { email: emailValue })

      const codeInput = document.createElement('input')

      codeInput.type = 'text'
      codeInput.inputMode = 'numeric'
      codeInput.autocomplete = 'one-time-code'
      codeInput.maxLength = 6
      codeInput.placeholder = '000000'
      codeInput.className = 'mx-input mx-input-code'
      codeInput.required = true
      codeInput.disabled = busy

      codeInput.addEventListener('input', () => {
        const digits = codeInput.value.replace(/\D/g, '').slice(0, 6)

        if (codeInput.value !== digits) codeInput.value = digits
        if (digits.length === 6 && !busy) {
          void finishSignIn(() => MexericaClient.verifyEmailOtp(currentServer, emailValue, digits))
        }
      })

      const submitBtn = document.createElement('button')

      submitBtn.type = 'submit'
      submitBtn.className = 'mx-btn mx-btn-primary mx-full'
      submitBtn.disabled = busy
      submitBtn.textContent = busy ? t('verifyingCode') : t('verifyCode')

      const links = document.createElement('div')

      links.className = 'mx-auth-links'
      const backBtn = document.createElement('button')

      backBtn.type = 'button'
      backBtn.className = 'mx-link-btn'
      backBtn.textContent = t('changeEmail')
      backBtn.disabled = busy
      backBtn.addEventListener('click', () => {
        step = 'start'
        errorText = ''
        render()
      })

      const resendBtn = document.createElement('button')

      resendBtn.type = 'button'
      resendBtn.className = 'mx-link-btn'
      resendBtn.textContent = t('resendCode')
      resendBtn.disabled = busy
      resendBtn.addEventListener('click', async () => {
        busy = true
        errorText = ''
        render()
        try {
          await MexericaClient.requestEmailOtp(currentServer, emailValue)
        } catch (err) {
          errorText = err instanceof Error ? err.message : String(err)
        } finally {
          busy = false
          render()
        }
      })
      links.append(backBtn, resendBtn)

      form.append(prompt, codeInput, submitBtn, links)
      form.addEventListener('submit', (ev) => {
        ev.preventDefault()
        const digits = codeInput.value.replace(/\D/g, '').trim()

        if (digits.length < 4 || busy) return
        void finishSignIn(() => MexericaClient.verifyEmailOtp(currentServer, emailValue, digits))
      })
      root.appendChild(form)
      queueMicrotask(() => codeInput.focus())
    } else {
      const form = document.createElement('form')

      form.className = 'mx-auth-form'
      const prompt = document.createElement('p')

      prompt.className = 'mx-auth-prompt'
      prompt.textContent = t('mfaPrompt')

      const mfaInput = document.createElement('input')

      mfaInput.type = 'text'
      mfaInput.inputMode = 'text'
      mfaInput.autocomplete = 'one-time-code'
      mfaInput.maxLength = 32
      mfaInput.placeholder = '000000'
      mfaInput.className = 'mx-input mx-input-code'
      mfaInput.required = true
      mfaInput.disabled = busy

      const submitBtn = document.createElement('button')

      submitBtn.type = 'submit'
      submitBtn.className = 'mx-btn mx-btn-primary mx-full'
      submitBtn.disabled = busy
      submitBtn.textContent = busy ? t('verifyingCode') : t('verifyCode')

      form.append(prompt, mfaInput, submitBtn)
      form.addEventListener('submit', (ev) => {
        ev.preventDefault()
        const code = mfaInput.value.trim()

        if (!code || busy) return
        void finishSignIn(() => MexericaClient.verifyMfa(currentServer, pendingMfaToken, code))
      })
      root.appendChild(form)
      queueMicrotask(() => mfaInput.focus())
    }

    if (errorText) {
      const errEl = document.createElement('p')

      errEl.className = 'mx-auth-error'
      errEl.textContent = errorText
      root.appendChild(errEl)
    }

    if (step === 'start') {
      const details = document.createElement('details')

      details.className = 'mx-server-disclosure'
      if (currentServer !== DEFAULT_SERVER_URL) details.open = true
      const summary = document.createElement('summary')

      summary.textContent = t('customServerToggle')
      const body = document.createElement('div')

      body.className = 'mx-server-disclosure-body'
      const label = document.createElement('label')

      label.className = 'mx-field-label'
      label.textContent = t('serverLabel')
      const srvInput = document.createElement('input')

      srvInput.type = 'url'
      srvInput.className = 'mx-input mx-input-sm'
      srvInput.placeholder = t('serverPlaceholder')
      srvInput.value = currentServer
      srvInput.addEventListener('change', () => {
        const normalized = normalizeServerUrl(srvInput.value)

        if (!normalized) {
          errorText = t('invalidServer')
          render()

          return
        }
        errorText = ''
        currentServer = normalized
        if (normalized !== persistedServer) {
          persistedServer = normalized
          void saveSettings({ serverUrl: normalized })
        }
        void probeProviders()
      })
      body.append(label, srvInput)

      const pwLabel = document.createElement('label')

      pwLabel.className = 'mx-field-label'
      pwLabel.style.marginTop = '8px'
      pwLabel.textContent = 'E-mail e senha (self-host)'
      const pwEmail = document.createElement('input')

      pwEmail.type = 'email'
      pwEmail.className = 'mx-input mx-input-sm'
      pwEmail.placeholder = t('emailPlaceholder')
      pwEmail.value = emailValue
      pwEmail.disabled = busy
      pwEmail.addEventListener('input', () => {
        emailValue = pwEmail.value
      })
      const pwInput = document.createElement('input')

      pwInput.type = 'password'
      pwInput.className = 'mx-input mx-input-sm'
      pwInput.placeholder = 'Senha'
      pwInput.autocomplete = 'current-password'
      pwInput.value = passwordValue
      pwInput.disabled = busy
      pwInput.addEventListener('input', () => {
        passwordValue = pwInput.value
      })
      const pwBtn = document.createElement('button')

      pwBtn.type = 'button'
      pwBtn.className = 'mx-btn mx-btn-secondary mx-btn-sm mx-full'
      pwBtn.disabled = busy
      pwBtn.textContent = 'Entrar com senha'
      pwBtn.addEventListener('click', () => {
        const em = (pwEmail.value || emailValue).trim()
        const pw = pwInput.value

        if (!em || !pw || busy) return
        emailValue = em
        passwordValue = ''
        void finishSignIn(() => MexericaClient.signInPassword(currentServer, em, pw))
      })
      body.append(pwLabel, pwEmail, pwInput, pwBtn)
      details.append(summary, body)
      root.appendChild(details)
    }
  }

  render()
  void probeProviders()
}
