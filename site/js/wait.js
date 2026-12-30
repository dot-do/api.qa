/* wait.js: the page someone watches while their check runs. The Worker sends the top of the report page at once and
   keeps the response open, and tells this script about each request as the check makes it (AXW, in src/site/serve.ts).
   So what prints here is what's really being asked, in the order it's asked, and what came back.
   It starts before the rest of the page arrives. site.js comes with the report and takes over from it (qa.js, "a check that was running"). */
import './ax.js'
import './field.js'
import { asks } from './asks.js'
const AX = window.AX,
  root = document.documentElement
function go() {
  const m = document.getElementById('wait'),
    w = self.AXW
  if (!m || !w || AX.live) return
  const term = m.querySelector('.asks'),
    card = m.querySelector('.gcard'),
    d = card.querySelector('.raw').textContent
  /* hold: the wait stays until qa.js has shown it out. Without motion the report simply takes its place */
  const live = (AX.live = { glow: null, hold: !AX.reduced, done: false })
  if (live.hold) root.classList.add('live')
  try {
    const glow = new AX.Glow(`GET ${d} `)
    if (glow.ok) {
      glow.mount(m.querySelector('.glow'), '', '')
      glow.scan(true)
      live.glow = glow
    }
  } catch (e) {
    live.glow = null
  }
  const print = asks(term.querySelector('pre'), term.querySelector('.gbar'), {
    glow: () => (live.done ? null : live.glow),
    from: card.querySelector('.cells'),
  })
  const hear = (e) => {
    if (e === 0) {
      live.done = true
      if (live.hold) root.classList.add('landed')
    } else print(e)
  }
  w.q.forEach(hear)
  w.to = hear
}
/* the script can be here before the page is */
if (self.AXW && document.getElementById('wait')) go()
else self.AXgo = go
