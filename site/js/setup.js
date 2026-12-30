/* setup.js: what the other scripts share. The pages' own functions come from src/site, so a card drawn here is the card the Worker draws. */
import * as pages from '../../src/site/browser.ts'
const root = document.documentElement,
  small = innerWidth <= 600,
  mid = innerWidth <= 860
window.AX = {
  pages,
  dark: () => root.dataset.theme === 'dark',
  reduced: matchMedia('(prefers-reduced-motion:reduce)').matches,
  /* the one 3D letter, in the grade section */
  FORMS: {
    hero: {
      body: 0.52,
      n: [9000, 5200],
      fit: small ? 0.5 : mid ? 0.48 : 0.5,
      lift: small ? 0.12 : 0.1,
      font: 16,
      pitch: 0.2,
      ring: { r0: 1.34, gap: 0.2, g: 0.1, n: small ? 4 : 7, drop: 0.6 },
    },
  },
}
document.body.style.setProperty('-webkit-text-size-adjust', '100%', 'important')
/* a report that was still being checked when the page opened has taken the place of its waiting card by now */
const wait = document.getElementById('wait')
if (wait) {
  wait.remove()
  document.title = document.querySelector('main:not(#agent)').dataset.title
}
