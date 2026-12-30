/* kit.js: what every page in the family does. Buttons that join, labels that re-set themselves, the bar, the theme, terminals,
   and the switch that turns a page into what an agent reads. apis.ax uses the same one. */
{
  const AX = window.AX,
    $ = (s, e = document) => e.querySelector(s),
    $$ = (s, e = document) => [...e.querySelectorAll(s)]
  const root = document.documentElement,
    reduced = AX.reduced,
    clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
    wait = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms))
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const BONE = '#EFEEE9',
    COAL = '#232323',
    INK = () => (AX.dark() ? BONE : COAL),
    PAPER = () => (AX.dark() ? COAL : BONE),
    vw = () => root.clientWidth,
    phone = () => vw() < 760,
    small = () => vw() <= 600

  /* ---------- light and dark ----------
   The system decides until someone presses the switch. Pressing it back to what the system says hands it over again */
  {
    const mq = matchMedia('(prefers-color-scheme:dark)'),
      b = $('#theme'),
      name = () => {
        b && b.setAttribute('aria-label', `Switch to ${AX.dark() ? 'light' : 'dark'}`)
        $$('[data-theme-to]').forEach((x) => {
          const on = (x.dataset.themeTo === 'dark') === AX.dark()
          x.setAttribute('aria-checked', on)
          x.tabIndex = on ? 0 : -1
        })
      },
      apply = () => {
        name()
        if (AX.gl) AX.gl.home()
        AX.refields()
        dispatchEvent(new Event('ax:theme'))
      }
    const keep = (v) => {
      try {
        v ? localStorage.setItem('theme', v) : localStorage.removeItem('theme')
      } catch (e) {}
    }
    const T = $$('[data-theme-to]'),
      set = (to) => {
        root.dataset.theme = to
        keep(to === (mq.matches ? 'dark' : 'light') ? '' : to)
        apply()
      }
    if (b) b.onclick = () => set(AX.dark() ? 'light' : 'dark')
    T.forEach((x, i) => {
      x.onclick = () => set(x.dataset.themeTo)
      x.onkeydown = (e) => {
        if (/^Arrow/.test(e.key)) {
          e.preventDefault()
          T[1 - i].focus()
          T[1 - i].click()
        }
      }
    })
    mq.addEventListener('change', () => {
      let kept = ''
      try {
        kept = localStorage.getItem('theme')
      } catch (e) {}
      if (!kept) {
        root.dataset.theme = mq.matches ? 'dark' : 'light'
        apply()
      }
    })
    let was = AX.dark()
    new MutationObserver(() => {
      if (AX.dark() !== was) {
        was = AX.dark()
        apply()
      }
    }).observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    name()
  }

  /* ---------- line breaks on a phone ---------- */
  const TX = 'p,dd,h3,h4,.q,.sb,.stub li,.ls,.li,.is',
    glue = (s) =>
      s
        .replace(/([.?!] \S{1,3}) (?:(\S{1,3}) )?/g, (m, a, b) => a + '\u00a0' + (b ? b + '\u00a0' : ''))
        .replace(/(^|\s)(an?|A|An) (?=\S)/g, '$1$2\u00a0')
        .replace(/\b(\w{1,7})-(?=\w{1,8}\b)/g, '$1-\u2060'),
    tie = (s) => (small() ? glue(s) : s)
  const lineW = (p) => {
    const r = document.createRange(),
      L = []
    r.selectNodeContents(p)
    for (const b of r.getClientRects()) {
      if (b.width < 1) continue
      const m = (b.top + b.bottom) / 2,
        l = L.find((l) => Math.abs(l.m - m) < 9)
      if (l) {
        l.a = Math.min(l.a, b.left)
        l.b = Math.max(l.b, b.right)
      } else L.push({ m, a: b.left, b: b.right })
    }
    return L.map((l) => l.b - l.a)
  }
  const tidy = (el) => {
    const P = $$(TX, el).filter((p) => p.offsetParent && !p.closest('.md,.wire,.nw,pre'))
    if (!small()) {
      P.forEach((p) => (p.style.textWrap = ''))
      return
    }
    P.forEach((p) => {
      if (p._tied !== p.textContent) {
        const w = document.createTreeWalker(p, 4)
        let n
        while ((n = w.nextNode())) {
          const g = glue(n.data)
          if (g !== n.data) n.data = g
        }
        p._tied = p.textContent
      }
      p.style.textWrap = ''
    })
    const M = P.map(lineW)
    P.forEach((p, i) => {
      const w = M[i]
      if (w.length > 1 && w[w.length - 1] < (w.length > 2 ? 0.28 : 0.36) * Math.max(...w)) p.style.textWrap = 'balance'
    })
  }
  let tidyT = 0
  const tidyAll = () => {
    clearTimeout(tidyT)
    tidyT = setTimeout(() => tidy(document.body), 60)
  }
  addEventListener('resize', tidyAll)
  document.addEventListener(
    'toggle',
    (e) => {
      if (small()) tidy(e.target)
    },
    true,
  )
  document.fonts.ready.then(tidyAll)
  document.addEventListener('click', () => {
    if (small()) tidyAll()
  })

  /* ---------- labels re-set themselves, one character at a time ---------- */
  async function retype(el, to) {
    const id = (el._id = (el._id || 0) + 1),
      from = el.textContent,
      n = Math.max(from.length, to.length)
    if (reduced) {
      el.textContent = to
      return
    }
    const ch = 'QA/402·{}[]:'
    for (let i = 0; i <= n; i += Math.max(1, n / 16)) {
      if (el._id !== id) return
      const k = Math.floor(i)
      el.textContent =
        to.slice(0, k) + [...to.slice(k, k + 3)].map((c, j) => (c === ' ' ? ' ' : ch[(k * 3 + j) % ch.length])).join('') + from.slice(k + 3)
      await wait(18)
    }
    el.textContent = to
  }
  async function copy(btn, text) {
    const sp = $('span:last-of-type', btn),
      was = btn.dataset.was || (btn.dataset.was = sp.textContent),
      goo = btn.classList.contains('goo')
    if (!goo) btn.style.minWidth = btn.offsetWidth + 'px'
    let ok = true
    try {
      await navigator.clipboard.writeText(text)
    } catch (e) {
      /* some browsers block the clipboard inside a frame. The old way still works there */ const t = document.createElement('textarea'),
        was = document.activeElement
      t.value = text
      t.readOnly = true
      t.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
      document.body.append(t)
      t.focus({ preventScroll: true })
      t.setSelectionRange(0, text.length)
      try {
        ok = document.execCommand('copy')
      } catch (x) {
        ok = false
      }
      t.remove()
      if (was && was.focus) was.focus({ preventScroll: true })
    }
    btn.classList.add('done')
    if (goo) sp.style.minWidth = sp.offsetWidth + 'px'
    await retype(sp, ok ? 'Copied' : 'Not copied')
    clearTimeout(btn._t)
    btn._t = setTimeout(async () => {
      btn.classList.remove('done')
      await retype(sp, btn.dataset.was)
      btn.style.minWidth = sp.style.minWidth = ''
    }, 1500)
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]')
    if (b) copy(b, b.dataset.copy)
  })

  /* ---------- joined buttons: the neck between the two halves stretches, snaps and heals ---------- */
  const goos = []
  function goo(el) {
    const [a, b] = $$(':scope>span', el),
      s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    s.setAttribute('aria-hidden', 'true')
    s.append(p)
    el.append(s)
    el.classList.add('g')
    const o = { el, a, b, p, g: 5, vg: 0, n: 1, vn: 0, tg: 5, tn: 1, run: false }
    goos.push(o)
    const draw = () => {
      const w1 = a.offsetWidth,
        w2 = b.offsetWidth,
        h = el.offsetHeight,
        r = 9,
        x2 = w1 + Math.max(0, o.g),
        hb = clamp(o.n, 0, 1.6) * h * 0.24,
        cy = h / 2,
        f = Math.min(6, o.g * 0.9)
      b.style.transform = `translateX(${(o.g - 5).toFixed(2)}px)`
      const L = `M${r},0H${w1 - r}A${r},${r} 0 0 1 ${w1},${r}`,
        L2 = `V${h - r}A${r},${r} 0 0 1 ${w1 - r},${h}H${r}A${r},${r} 0 0 1 0,${h - r}V${r}A${r},${r} 0 0 1 ${r},0Z`,
        R1 = `V${r}A${r},${r} 0 0 1 ${x2 + r},0H${x2 + w2 - r}A${r},${r} 0 0 1 ${x2 + w2},${r}V${h - r}A${r},${r} 0 0 1 ${x2 + w2 - r},${h}H${x2 + r}A${r},${r} 0 0 1 ${x2},${h - r}`,
        m = (w1 + x2) / 2
      if (hb < 1) {
        const d = o.g > 7 ? 0 : 0
        p.setAttribute('d', `${L}${L2}M${x2},${cy}${R1}Z`)
      } else
        p.setAttribute(
          'd',
          `${L}V${cy - hb - f}Q${w1},${cy - hb} ${m},${cy - hb}Q${x2},${cy - hb} ${x2},${cy - hb - f}${R1}V${cy + hb + f}Q${x2},${cy + hb} ${m},${cy + hb}Q${w1},${cy + hb} ${w1},${cy + hb + f}${L2}`,
        )
    }
    const step = () => {
        o.vg = (o.vg + (o.tg - o.g) * 0.2) * 0.72
        o.g += o.vg
        o.vn = (o.vn + (o.tn - o.n) * 0.24) * 0.66
        o.n += o.vn
        draw()
        if (Math.abs(o.vg) + Math.abs(o.vn) + Math.abs(o.tg - o.g) + Math.abs(o.tn - o.n) > 0.02) requestAnimationFrame(step)
        else {
          o.run = false
          o.g = o.tg
          o.n = o.tn
          draw()
        }
      },
      go = (g, n) => {
        o.tg = g
        o.tn = n
        if (reduced) return
        if (!o.run) {
          o.run = true
          requestAnimationFrame(step)
        }
      }
    o.draw = draw
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') {
        go(13, 0)
      }
    })
    el.addEventListener('pointerleave', () => go(5, 1))
    el.addEventListener('pointerdown', () => go(1.5, 1.6))
    el.addEventListener('pointerup', () => go(5, 1))
    const ro = new ResizeObserver(draw)
    ro.observe(a)
    ro.observe(b)
    draw()
  }
  $$('.goo').forEach(goo)
  AX.goo = goo
  document.fonts.ready.then(() => goos.forEach((o) => o.draw()))

  /* ---------- the bar ---------- */
  const burger = $('#burger'),
    menu = $('#menu'),
    links = $$('#menu a'),
    prog = $('#prog')
  const onScroll = () => {
    prog.style.setProperty('--s', clamp(scrollY / Math.max(1, root.scrollHeight - innerHeight), 0, 1) * 100 + '%')
    const at = (AX.name || '').split('/')[0]
    links.forEach((l) => l.classList.toggle('at', l.dataset.at === at))
  }
  addEventListener('scroll', onScroll, { passive: true })
  /* phones: the bar slides away as you read down and comes back when you turn up, so only one bar is ever in the way */
  let navY = scrollY,
    navA = 0,
    navOff = false,
    navT = 0
  const navB = () => (navOff ? 0 : $('.bar').offsetHeight),
    navSet = (v) => {
      if (v !== navOff) {
        navOff = v
        root.classList.toggle('nh', v)
      }
    }
  addEventListener(
    'scroll',
    () => {
      const y = clamp(scrollY, 0, root.scrollHeight - innerHeight),
        d = y - navY
      navY = y
      if (!(small() || innerHeight <= 520) || y < 72 || menu.classList.contains('open')) {
        navA = 0
        return navSet(false)
      }
      if (performance.now() < navT) {
        navA = 0
        return
      }
      navA = Math.sign(d) === Math.sign(navA) ? navA + d : d
      if (navA > 10) navSet(true)
      else if (navA < -14) navSet(false)
    },
    { passive: true },
  )
  const navHold = (ms = 160) => {
    navT = performance.now() + ms
  }
  $('#nav').addEventListener('focusin', () => navSet(false))
  const setMenu = (o) => {
    menu.classList.toggle('open', o)
    burger.setAttribute('aria-expanded', o)
    burger.setAttribute('aria-label', o ? 'Close menu' : 'Menu')
  }
  burger.onclick = () => setMenu(!menu.classList.contains('open'))
  menu.addEventListener('click', (e) => {
    if (e.target.closest('a')) setMenu(false)
  })
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setMenu(false)
  })
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#nav')) setMenu(false)
  })
  links.forEach((a) =>
    a.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') retype(a, a.dataset.t || (a.dataset.t = a.textContent))
    }),
  )

  /* ---------- code, and one terminal: tabs on the left, a typed response on the right ---------- */
  const J = (o) => JSON.stringify(o, (k, v) => (k[0] === '_' ? undefined : v), 2),
    hl = (s) =>
      esc(s).replace(/(&quot;(?:(?!&quot;).)*&quot;)(\s*:)?|(?<=: )(-?[\d.]+|true|false|null)/g, (m, q, k) =>
        k ? `<b>${q}</b>${k}` : `<i>${m}</i>`,
      ),
    mdl = (s) =>
      esc(s)
        .split('\n')
        .map((l) =>
          /^#/.test(l) ? `<b>${l}</b>` : l.replace(/`[^`]+`|https?:\/\/[^\s)<]+|(?<=^\| )[A-Z_]{2,}(?= )/g, (m) => `<i>${m}</i>`),
        )
        .join('\n')
  const line = (h) => {
    const n = h.length - h.trimStart().length,
      d = document.createElement('div')
    d.innerHTML = h.trimStart() || '&nbsp;'
    d.style.cssText = n || /^([{}\[\]"|-]|&quot;|<b>&quot;)/.test(h) ? `padding-left:${n + 2}ch;text-indent:-2ch` : ''
    return d
  }
  function arrows(box, bs) {
    box.addEventListener('keydown', (e) => {
      const i = bs.indexOf(document.activeElement),
        d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
      if (i >= 0 && d) {
        e.preventDefault()
        const n = bs[(i + d + bs.length) % bs.length]
        n.focus()
        n.click()
      }
    })
  }
  function Term(el, outs) {
    const cb = $$('.cmds button', el),
      out = $('pre', el),
      scr = $('.screen', el),
      mt = $('.meta', el),
      cp = $('.cp', el),
      pick = document.createElement('select'),
      lab = document.createElement('label')
    pick.setAttribute('aria-label', 'What the agent asks for')
    lab.className = 'tsel'
    cb.forEach((b, i) => pick.add(new Option($('code', b).textContent, i, false, b.getAttribute('aria-selected') === 'true')))
    lab.append(pick)
    $('.cmds', el).before(lab)
    pick.onchange = () => cb[pick.value].click()
    let id = 0,
      key = $('.cmds [aria-selected=true]', el).dataset.k,
      plain = ''
    const run = async (k, still) => {
      key = k
      const me = ++id,
        html = outs[k](),
        d = document.createElement('div')
      d.innerHTML = html
      plain = d.textContent
      mt.innerHTML = `${plain.split('\n').length} lines<br>${(new Blob([plain]).size / 1024).toFixed(1)} KB<br>No HTML`
      scr.scrollTop = 0
      const ls = html.split('\n').map(line)
      out.innerHTML = ''
      if (reduced || still) return out.append(...ls)
      for (let i = 0; i < ls.length; i++) {
        if (me !== id) return
        ls[i].className = 'ln'
        out.append(ls[i])
        if (i < 26) await wait(15)
      }
    }
    cb.forEach(
      (b, i) =>
        (b.onclick = () => {
          cb.forEach((x, j) => {
            x.setAttribute('aria-selected', j === i)
            x.tabIndex = j === i ? 0 : -1
          })
          pick.value = i
          const bar = b.parentElement
          bar.scrollTo({ left: b.offsetLeft - (small() ? 44 : 10), behavior: reduced ? 'auto' : 'smooth' })
          run(b.dataset.k)
        }),
    )
    arrows($('.cmds', el), cb)
    if (cp) cp.onclick = () => copy(cp, plain)
    {
      const bar = $('.cmds', el),
        on = $('[aria-selected=true]', bar)
      if (bar.scrollWidth > bar.clientWidth + 4) bar.scrollLeft = on.offsetLeft - (small() ? 44 : 10)
    }
    return {
      run: (still) => run(key, still),
      first: () => {
        cb.forEach((x, j) => {
          x.setAttribute('aria-selected', !j)
          x.tabIndex = j ? -1 : 0
        })
        pick.value = 0
        run(cb[0].dataset.k, true)
      },
    }
  }

  /* ---------- the switch: whichever page is open becomes its own source ---------- */
  const view = $('#view'),
    agent = $('#agent'),
    md = $('#md')
  let keepY = 0,
    flip = false
  const reading = () => AX.reading()
  const mdInl = (s) =>
    s
      .split(/(\[[^\]]+\]\([^)\s]+\):?\s*|`[^`]+`|https?:\/\/[^\s)<]+)/)
      .map((x) => {
        const l = x.match(/^\[([^\]]+)\]\((?:https?:\/\/)?([^)\s]+)\)/)
        return l
          ? `<b>${esc(l[1])}</b><span class="u">${esc(l[2].replace(/^api\.qa(?=\/)/, ''))}</span>`
          : x[0] === '`'
            ? `<i${x.length < 26 ? ' class="nw"' : ''}>${esc(x.slice(1, -1))}</i>`
            : /^https?:/.test(x)
              ? `<i>${esc(x)}</i>`
              : esc(x)
      })
      .join('')
  /* on a phone the markdown is set, not dumped: headings fold, code can be copied, a table keeps its rows */
  const mdSmall = (src) => {
    const L = src.trimEnd().split('\n'),
      lvl = (l) => (l.match(/^#+/) || [''])[0].length
    let o = '',
      st = []
    const end = (n) => {
        while (st.length && st[st.length - 1] >= n) {
          o += '</div></div>'
          st.pop()
        }
      },
      cells = (x) =>
        x
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim())
    /* a paragraph or a quote that was wrapped by hand is one paragraph, so its lines are joined before they're set */
    for (let i = L.length - 1, code = false; i > 0; i--) {
      if (L[i].startsWith('```')) code = !code
      if (code) continue
      const q = L[i].startsWith('> ') && L[i - 1].startsWith('> '),
        T = (l) => /^(?!```|- |\d+\. )[^\s#>|]/.test(l),
        t = T(L[i]) && T(L[i - 1])
      if (q || t) {
        L[i - 1] += ' ' + (q ? L[i].slice(2) : L[i])
        L.splice(i, 1)
      }
    }
    for (let i = 0; i < L.length; i++) {
      const l = L[i],
        h = lvl(l)
      if (!l.trim()) continue
      if (h === 1) {
        o += `<p class="t"><span class="k"># </span>${esc(l.slice(2))}</p>`
        continue
      }
      if (h) {
        end(h)
        o += `<div class="fold"><p class="h"><button type="button" aria-expanded="true"><span><span class="k">${'#'.repeat(h)} </span>${esc(l.slice(h + 1))}</span><svg class="i" aria-hidden="true"><use href="#i-up"/></svg></button></p><div class="fb">`
        st.push(h)
        continue
      }
      if (l.startsWith('```')) {
        const c = []
        while (++i < L.length && !L[i].startsWith('```')) c.push(L[i])
        const t = c.join('\n')
        o += `<button class="btn raw mc" type="button" data-copy="${esc(t)}"><span>${esc(t)}</span></button>`
        continue
      }
      if (l[0] === '|') {
        const hd = cells(l),
          R = []
        i++
        while (L[i + 1] && L[i + 1][0] === '|') R.push(cells(L[++i]))
        o += `<div class="tb c${hd.length}"><p class="th">${hd.map((c) => `<span>${esc(c)}</span>`).join('')}</p>${R.map((c) => `<p>${c.map((v) => `<span${v === 'Yes' || v === 'No' ? ` class="${v === 'Yes' ? 'ay' : 'an'}"` : ''}>${mdInl(v)}</span>`).join('')}</p>`).join('')}</div>`
        continue
      }
      if (/^  \S/.test(l)) {
        o += `<p class="ls">${mdInl(l.trim())}</p>`
        continue
      }
      const m = l.match(/^(-|\d+\.) (.*)$/)
      o += m
        ? `<p class="li${m[1] === '-' ? '' : ' o'}" data-m="${m[1]}">${mdInl(m[2])}</p>`
        : l.startsWith('> ')
          ? `<p class="bq">${mdInl(l.slice(2))}</p>`
          : `<p>${mdInl(l)}</p>`
    }
    end(0)
    return o
  }
  let mdWas = null
  addEventListener('resize', () => {
    if (root.dataset.view === 'agent' && mdWas !== small()) buildMd()
  })
  function buildMd() {
    const r = reading(),
      kb = (n) => (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB'
    $('#wire-url').textContent = r.url
    const code = $$('.wire b', agent).find((b) => /^\d{3}$/.test(b.textContent))
    if (code) code.textContent = AX.name === 'lost' ? '404' : '200'
    mdWas = small()
    md.innerHTML = mdWas
      ? mdSmall(r.md)
      : r.md
          .split('\n')
          .map((l) => `<p class="${/^#/.test(l) ? 'h' : ''}">${/^```/.test(l) ? esc(l) : mdl(l)}</p>`)
          .join('')
    $('#weight').textContent =
      `${kb(new Blob([r.md]).size)} of markdown. The page people see is ${kb(new Blob([$('#' + AX.page).outerHTML]).size)} of HTML.`
  }
  const show = (p) =>
    $$('main').forEach((m) => {
      if (m.id !== 'agent') m.hidden = m.id !== p
    })
  async function setView(on, to) {
    if (flip || on === (root.dataset.view === 'agent')) return
    flip = true
    view.setAttribute('aria-checked', on)
    setMenu(false)
    if (on) {
      keepY = scrollY
      buildMd()
      root.dataset.view = 'agent'
      show(AX.page)
      agent.hidden = false
      scrollTo({ top: 0, behavior: 'instant' })
    } else {
      if (to !== undefined) keepY = to
      agent.hidden = true
      root.dataset.view = 'human'
      show(AX.page)
      scrollTo({ top: keepY, behavior: 'instant' })
    }
    onScroll()
    flip = false
  }
  md.addEventListener('click', (e) => {
    const b = e.target.closest('.fold .h button')
    if (!b) return
    const f = b.closest('.fold'),
      shut = f.classList.toggle('shut')
    b.setAttribute('aria-expanded', !shut)
  })
  $('#mdcopy').onclick = (e) => copy(e.currentTarget, reading().md)

  tidy(document.body)
  AX.ui = {
    $,
    $$,
    esc,
    retype,
    copy,
    wait,
    clamp,
    J,
    hl,
    mdl,
    line,
    Term,
    arrows,
    setView,
    buildMd,
    show,
    view,
    busy: () => flip,
    setMenu,
    onScroll,
    navSet,
    navHold,
    navB,
    tie,
    tidy,
    goo,
    phone,
    small,
    reduced,
    INK,
    PAPER,
    BONE,
    COAL,
  }
}
