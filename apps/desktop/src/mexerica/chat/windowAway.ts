/** Says on the page whether the person is in another app, for what only decorates to rest. */
export function markWindowAway(): () => void {
  const mark = () =>
    document.documentElement.classList.toggle('window-away', !document.hasFocus())

  mark()
  window.addEventListener('focus', mark)
  window.addEventListener('blur', mark)

  return () => {
    window.removeEventListener('focus', mark)
    window.removeEventListener('blur', mark)
  }
}
