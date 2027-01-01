import { t } from '../src/i18n'

/** On a phone's width, opening a row shows its chat and the button goes back to the list. */
export function followNarrowView() {
  const show = (view: 'list' | 'chat') => {
    document.body.dataset.webView = view
  }
  const back = document.createElement('button')

  back.className = 'web-back'
  back.type = 'button'
  back.textContent = `‹ ${t('Conversations')}`
  back.addEventListener('click', () => show('list'))
  document.body.append(back)
  document.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-sidebar-row]')) show('chat')
  })
  show('list')
}
