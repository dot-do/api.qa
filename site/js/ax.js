/* ax.js: the one object the scripts share. wait.js makes it first when a check is still running, so setup.js adds to it and never replaces it. */
const root = document.documentElement
window.AX = window.AX || {
  dark: () => root.dataset.theme === 'dark',
  reduced: matchMedia('(prefers-reduced-motion:reduce)').matches,
}
