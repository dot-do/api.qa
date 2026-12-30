/* asks.js: a check being asked, in a window. The Worker tells the page about each request as the check makes it and again
   when it's answered (src/site/serve.ts, `reportAsked`), and this prints them: the method, the address, what it said it
   would accept, and the status that came back. Nothing here is timed or made up. The report page's wait (wait.js) and
   the home page (qa.js) both use it, so a check looks the same wherever it was started. */
export function asks(pre, bar, o = {}) {
  const lines = new Map()
  let n = 0,
    log = '',
    said = 0
  return (e) => {
    if (!Array.isArray(e)) return n
    const [k, a, b, c] = e
    if (typeof a === 'string') {
      const l = document.createElement('span'),
        v = document.createElement('b')
      l.className = 'l ln'
      v.textContent = a
      l.append(v, ' ' + b)
      /* the same address is asked more than once, as a browser and as an agent, so the line says which */
      if (c && c !== '*/*') {
        const as = document.createElement('i')
        as.textContent = c
        l.append('  ', as)
      }
      pre.append(l)
      lines.set(k, l)
      n++
      log += `${a} ${b} `
      pre.scrollTop = pre.scrollHeight
    } else {
      const l = lines.get(k)
      if (l && !l.querySelector('em')) {
        const s = document.createElement('em')
        if (!a) s.className = 'n'
        s.textContent = a || 'None'
        l.append('  ', s)
      }
      log += `${a || 'no answer'} `
      /* each answer sends a ring through the field behind: red when nothing came back */
      const g = o.glow && o.glow()
      if (g && o.from) g.ring(o.from, !a)
    }
    bar.innerHTML = `<span>Asking</span><span>${n} ${n === 1 ? 'request' : 'requests'}</span>`
    /* the field is set in the requests themselves */
    const g = o.glow && o.glow()
    if (g && performance.now() - said > 240) {
      said = performance.now()
      g.words(log)
    }
    return n
  }
}
