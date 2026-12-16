// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MEXERICA_SYMBOL_SVG } from './shared/brand'
import { setLocale, t } from './shared/i18n'
import { applyTheme, loadSettings, markOnboarded } from './shared/storage'

const root = document.getElementById('root') as HTMLElement

async function render(): Promise<void> {
  const settings = await loadSettings()

  setLocale(settings.language)
  applyTheme(settings.theme)

  root.replaceChildren()
  const card = document.createElement('div')

  card.className = 'page-card onboarding-card'
  card.innerHTML = `
    <div class="brand-header">
      <span class="brand-icon brand-icon--lg">${MEXERICA_SYMBOL_SVG}</span>
      <div>
        <h1>${t('onboardingTitle')}</h1>
        <p class="muted">${t('onboardingLead')}</p>
      </div>
    </div>
    <ol class="steps-list">
      <li>${t('onboardingStep1')}</li>
      <li>${t('onboardingStep2')}</li>
      <li>${t('onboardingStep3')}</li>
    </ol>
    <div class="row-actions">
      <button id="btn-go" type="button" class="btn btn-primary">${t('onboardingDone')}</button>
    </div>
  `
  root.appendChild(card)

  card.querySelector('#btn-go')?.addEventListener('click', async () => {
    await markOnboarded()
    await chrome.runtime.openOptionsPage()
  })
}

void render()
