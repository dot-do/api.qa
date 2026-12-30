/* qa.js: grade a domain, read the report, and try to cheat. Loaded last.
   The pages come from the Worker as finished HTML. This makes them move, and shows a report that arrives without a page load. */
{
  const AX = window.AX,
    { $, $$, esc, retype, copy, wait, clamp, J, Term, arrows, setView, view, onScroll, navHold, tidy, goo, phone, small, reduced, PAPER } =
      AX.ui,
    { ci, hash, noise } = AX,
    root = document.documentElement,
    P = AX.pages,
    { CHECKS, gradeFor, host, sentence, prompt } = P
  /* the real reports the home page came with, by domain */
  const DATA = $('#samples') ? JSON.parse($('#samples').textContent) : {},
    F = (c, o) => new AX.Field(typeof c === 'string' ? $(c) : c, o),
    WORDS = CHECKS.map((c) => `${c.q} ${c.ask.split('\n')[0]}`).join(' '),
    DK = () => (AX.dark() ? '#171717' : '#232323')
  /* a grade's color on the dark material. The same six api.qa has always used */
  const GC = { 'A+': '#48CD91', A: '#6DCF85', B: '#A4CE6C', C: '#F7B44E', D: '#FF8B4F', F: '#FA695E' },
    GOOD = '#48CD91',
    BAD = '#FA695E'
  const bind = (box, fn) => {
    const B = $$('button', box)
    B.forEach(
      (b, i) =>
        (b.onclick = () => {
          B.forEach((x, j) => {
            x.setAttribute('aria-checked', j === i)
            x.tabIndex = j === i ? 0 : -1
          })
          fn(i)
        }),
    )
    arrows(box, B)
  }
  const to = (el, o = {}) => {
    navHold(900)
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start', ...o })
  }
  /* the bar out of the way while a check is shown on a screen too narrow to hold it and the check both. It's back the
     moment the reader scrolls, reaches for it with the keyboard, or comes back to this page */
  let tucked = null
  const mark = (on) => {
    try {
      if (!!history.state?.tuck !== on) history.replaceState({ ...history.state, tuck: on ? 1 : 0 }, '')
    } catch (e) {}
  }
  const untuck = () => {
    mark(false)
    if (!tucked) return
    tucked()
    tucked = null
    root.classList.remove('tuck')
  }
  /* `to` is where the page is about to send itself. That move isn't the reader scrolling, however long a slow machine
     takes over it: it's over when the page is there, or when the browser says the scroll has ended, and not after some
     length of time. From then on a reader who moves the page is asking for the bar */
  const tuck = (to) => {
    untuck()
    let rest = null
    const land = () => {
      if (rest === null) rest = scrollY
    }
    const seen = () => {
      if (rest === null) {
        if (Math.abs(scrollY - to) <= 2) land()
      } else if (Math.abs(scrollY - rest) > 8) untuck()
    }
    /* a browser that doesn't say when a scroll ends, and a move the reader broke into, still come to rest */
    const late = setTimeout(land, 5000)
    addEventListener('scroll', seen, { passive: true })
    addEventListener('scrollend', land)
    /* a wheel or a finger is the reader, whenever it comes: there's no waiting for the page's own move to finish */
    addEventListener('wheel', untuck, { passive: true })
    addEventListener('touchmove', untuck, { passive: true })
    tucked = () => {
      clearTimeout(late)
      removeEventListener('scroll', seen)
      removeEventListener('scrollend', land)
      removeEventListener('wheel', untuck)
      removeEventListener('touchmove', untuck)
    }
    seen()
    root.classList.add('tuck')
    /* the page remembers it, for a reader who comes back to it from the report */
    mark(true)
  }
  $('#nav').addEventListener('focusin', untuck)
  /* back on a page that was left with its bar away, whether the browser kept the page or loaded it again: the bar is
     there, and the page is put where the line with the form is clear of it, so the bar isn't lying over the card */
  addEventListener('pageshow', () => {
    if (!history.state?.tuck) return
    untuck()
    requestAnimationFrame(() => {
      const line = $('#home .hsub')
      if (line) scrollBy({ top: line.getBoundingClientRect().top - 84, behavior: 'instant' })
    })
  })
  /* to a domain's report. With `move`, and where the browser can, the page moves into it: the card travels across
     (qa.css, "moving into a report"). The report's page says it takes part; this one says so only now, so no other link does it.
     Only for a report that's ready: a browser that's told to move keeps the old page up until the new one has all arrived */
  const visit = (d, move) => {
    if (move && !reduced && !$('#moves')) {
      document.head.insertAdjacentHTML('beforeend', '<style id="moves">@view-transition{navigation:auto}</style>')
      /* a browser only knows the page takes part once it has worked the styles out again, so it's made to, before leaving */
      void root.offsetWidth
    }
    location.href = '/' + d
  }
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copyme]')
    if (c) copy(c, $('pre', c.parentElement).textContent)
    const t = e.target.closest('[data-to]'),
      y = t && document.getElementById(t.dataset.to)
    if (y) to(y)
  })

  /* ---------- a fingerprint, and the seal drawn from it ----------
   SHA-256 in full, because the browser's own one is missing on plain http */
  const sha = (s) => {
    const K =
        sha.K ||
        (sha.K = (() => {
          const o = [],
            frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0
          for (let n = 2; o.length < 64; n++) {
            let p = true
            for (let i = 2; i * i <= n; i++)
              if (n % i === 0) {
                p = false
                break
              }
            if (p) o.push([frac(Math.cbrt(n)), frac(Math.sqrt(n))])
          }
          return o
        })()),
      b = [...new TextEncoder().encode(s)],
      l = b.length * 8,
      H = K.slice(0, 8).map((x) => x[1]),
      r = (x, n) => (x >>> n) | (x << (32 - n))
    b.push(128)
    while (b.length % 64 !== 56) b.push(0)
    b.push(0, 0, 0, 0, (l >>> 24) & 255, (l >>> 16) & 255, (l >>> 8) & 255, l & 255)
    for (let i = 0; i < b.length; i += 64) {
      const w = []
      for (let j = 0; j < 64; j++)
        w[j] =
          j < 16
            ? (b[i + j * 4] << 24) | (b[i + j * 4 + 1] << 16) | (b[i + j * 4 + 2] << 8) | b[i + j * 4 + 3]
            : ((r(w[j - 2], 17) ^ r(w[j - 2], 19) ^ (w[j - 2] >>> 10)) +
                w[j - 7] +
                (r(w[j - 15], 7) ^ r(w[j - 15], 18) ^ (w[j - 15] >>> 3)) +
                w[j - 16]) |
              0
      let [a, B, c, d, e, f, g, h] = H
      for (let j = 0; j < 64; j++) {
        const t = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[j][0] + w[j]) | 0,
          u = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & B) ^ (a & c) ^ (B & c))) | 0
        h = g
        g = f
        f = e
        e = (d + t) | 0
        d = c
        c = B
        B = a
        a = (t + u) | 0
      }
      ;[a, B, c, d, e, f, g, h].forEach((v, k) => (H[k] = (H[k] + v) | 0))
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('')
  }
  AX.sha = sha
  const TICK = ['.......', '......#', '.....##', '#...##.', '##.##..', '.###...', '..#....'],
    SHT = [...TICK.slice(1), '.......'],
    CROSS = ['#.....#', '##...##', '.##.##.', '..###..', '.##.##.', '##...##', '#.....#']
  function Seal(cv, signed) {
    const N = 25,
      C = 12
    let now = signed,
      was = signed,
      at = -9,
      ok = true
    const bit = (h, x, y) => {
        const m = Math.min(x, N - 1 - x),
          i = (y * 13 + m) % 256
        return (parseInt(h[i >> 2], 16) >> (i & 3)) & 1
      },
      txt = () => now.toUpperCase()
    const f = F(cv, {
      cw: () => cell(),
      ch: () => cell(),
      fit: 'floor',
      fps: 24,
      A: '#EFEEE9',
      A2: GOOD,
      A3: BAD,
      B: DK,
      pre(f) {
        f.warm(3.4)
      },
      fn(x, y, t, f, i) {
        if (x >= N || y >= N) return
        const d = Math.hypot(x - C, y - C)
        if (d > 12.4) return
        const h = d < (t - at) * 26 ? now : was,
          good = h === signed,
          c = txt()[(x + y * 7) % 64],
          mx = x - 9,
          my = y - 8,
          mk = mx >= 0 && mx < 7 && my >= 0 && my < 7,
          sh = P.shield(x, y)
        if (sh === 2) {
          if (!(mk && (good ? SHT : CROSS)[my][mx] === '#')) {
            f.b = good ? 2 : 3
            if (f.heat[i] > 0.2) f.c = ci(c)
          }
          return
        }
        if (sh) return
        if (d > 11.3) {
          const gap = !good && hash(x * 3 + ((t * 1.4) | 0), y) > 0.55
          if (!gap) {
            f.b = good ? 2 : 3
          } else {
            f.c = ci('·')
            f.a = 6
          }
          return
        }
        if (d > 10.4) return
        const a = bit(signed, x, y),
          b = bit(h, x, y)
        if (a === b) {
          if (a) {
            f.b = 1
            f.c = ci(c)
            f.a = 4
          } else if (f.heat[i] > 0.2) {
            f.c = ci(c)
            f.a = 12
          }
          return
        }
        const n = hash(x + ((t * 7) | 0), y * 1.7)
        f.b = n > 0.8 ? 3 : 0
        f.c = ci('/X·:0'[((n * 25) | 0) % 5])
        f.a = n > 0.4 ? 14 : 5
      },
    })
    function cell() {
      const d = Math.min(2, devicePixelRatio || 1)
      return Math.floor((cv.clientWidth * d) / N) / d
    }
    return {
      set(h) {
        if (h === now) return
        was = now
        now = h
        at = performance.now() / 1000
        if (reduced) {
          at = -9
          f.paint(1e4)
        }
        return now === signed
      },
      ok: () => now === signed,
      f,
    }
  }

  /* ---------- the grade card: point at a cell to read its question ---------- */
  const domain = (v) => {
    const d = v
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split(/[/:?#\s]/)[0]
    return d.length < 254 && /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(d) ? d : ''
  }
  function wire(card, r, lines) {
    const say = $('.gsay', card),
      was = say.innerHTML,
      B = $$('.cells button', card)
    let pin = -1
    const show = (k) => {
      B.forEach((b, i) => b.classList.toggle('on', i === k))
      if (lines) lines.forEach((l, i) => l.classList.toggle('on', i === k))
      if (k < 0) {
        say.innerHTML = was
        return
      }
      const it = r.axScore.items[k],
        c = CHECKS.find((c) => c.id === it.id),
        ok = it.verdict === 'pass'
      say.innerHTML = `<b class="${ok ? 'y' : 'n'}">${ok ? 'Yes' : 'No'}</b> ${esc(c.q)}<span>${esc(ok ? c.yes : c.no)}</span>`
    }
    B.forEach((b, i) => {
      b.onpointerenter = (e) => {
        if (e.pointerType === 'mouse') show(i)
      }
      b.onfocus = () => show(i)
      b.onclick = () => {
        pin = pin === i ? -1 : i
        show(pin)
      }
    })
    const box = $('.cells', card)
    box.onpointerleave = () => show(pin)
    box.addEventListener('focusout', (e) => {
      if (!box.contains(e.relatedTarget)) show((pin = -1))
    })
    if (lines)
      lines.forEach((l, i) => {
        l.onpointerenter = (e) => {
          if (e.pointerType === 'mouse') show(i)
        }
        l.onpointerleave = () => show(pin)
      })
  }
  const answers = (pre) =>
    $$('.l', pre)
      .filter((l) => $('em', l))
      .slice(0, 10)

  /* ---------- the letter ----------
   Set in Geist and printed over with the requests and answers it was judged from, the way a banknote is. A light passes across it now and then */
  const MK = new Set()
  let mkr = 0
  const mkl = (t) => {
    mkr = 0
    let on = 0
    for (const m of MK) {
      if (!m.el.isConnected) {
        MK.delete(m)
        m.io.disconnect()
        continue
      }
      if (m.on) {
        on = 1
        if (t - m.last > 40) {
          m.last = t
          m.draw(t)
        }
      }
    }
    if (on && !document.hidden && !reduced) mkr = requestAnimationFrame(mkl)
  }
  document.addEventListener('visibilitychange', () => {
    if (!mkr) mkr = requestAnimationFrame(mkl)
  })
  function letter(el, slow) {
    const txt = el.dataset.micro,
      s = $('b', el).textContent,
      cv = document.createElement('canvas'),
      g = cv.getContext('2d'),
      a = document.createElement('canvas'),
      G = a.getContext('2d')
    el.append(cv)
    el.classList.add('cut')
    const born = performance.now()
    let W = 0,
      H = 0,
      d = 1,
      rows = [],
      fs = 0,
      base = 0,
      x0 = 0,
      lh = 0
    const m = {
      el,
      on: false,
      last: 0,
      size() {
        d = Math.min(3, devicePixelRatio || 1)
        W = el.clientWidth
        H = el.clientHeight
        if (!W || !H) return
        cv.width = a.width = Math.round(W * d)
        cv.height = a.height = Math.round(H * d)
        G.font = '600 100px Geist,Arial,sans-serif'
        if ('letterSpacing' in G) G.letterSpacing = '-7px'
        const b = G.measureText(s),
          w = b.actualBoundingBoxRight + b.actualBoundingBoxLeft
        fs = Math.min(H / b.actualBoundingBoxAscent, W / w) * 100
        base = H
        x0 = (b.actualBoundingBoxLeft * fs) / 100
        const z = Math.max(6, Math.min(8, H / 30))
        lh = z * 1.36
        g.font = `500 ${z}px "Geist Mono",monospace`
        m.w = g.measureText('0000000000').width / 10 || z * 0.6
        const n = Math.ceil(W / m.w) + 1
        rows = Array.from({ length: Math.ceil(H / lh) + 1 }, (_, i) => (txt + ' ' + txt + txt).substr((i * n) % txt.length, n))
        m.z = z
        m.draw(performance.now())
      },
      draw(t) {
        if (!W) return
        const c = getComputedStyle(el).color,
          age = slow && !reduced ? (t - born) / 1000 : 9
        G.setTransform(d, 0, 0, d, 0, 0)
        G.globalCompositeOperation = 'source-over'
        G.clearRect(0, 0, W, H)
        G.font = `600 ${fs}px Geist,Arial,sans-serif`
        if ('letterSpacing' in G) G.letterSpacing = fs * -0.07 + 'px'
        G.fillStyle = c
        G.fillText(s, x0, base)
        if ('letterSpacing' in G) G.letterSpacing = '0px'
        /* it fills from the top, a line at a time, as the answers come in */
        const full = Math.min(1, age / 1.05)
        if (full < 1) {
          G.globalCompositeOperation = 'destination-in'
          G.fillStyle = '#000'
          G.beginPath()
          rows.forEach((r, i) => {
            const k = Math.max(0, Math.min(1, full * 1.7 - (i / rows.length) * 0.7))
            G.rect(0, i * lh, W * k, lh + 0.5)
          })
          G.fill()
        }
        G.globalCompositeOperation = 'source-atop'
        G.font = `500 ${m.z}px "Geist Mono",monospace`
        G.textBaseline = 'middle'
        const paper = AX.dark() ? '#10130F' : '#F4F3EF',
          at = (((t - born) / 5200) % 1) * 2.1 - 0.5
        G.fillStyle = paper
        const seg = 6,
          cw = m.w * seg
        rows.forEach((r, i) => {
          for (let k = 0; k * seg < r.length; k++) {
            const x = k * cw,
              u = x / W + ((i * lh) / H) * 0.45,
              l = reduced ? 0 : Math.exp(-(((u - at) * 5) ** 2))
            G.globalAlpha = Math.min(1, (AX.dark() ? 0.34 : 0.3) + hash(k, i) * 0.14 + l * 0.5)
            G.fillText(r.substr(k * seg, seg), x, (i + 0.5) * lh)
          }
        })
        G.globalAlpha = 1
        G.textBaseline = 'alphabetic'
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.clearRect(0, 0, cv.width, cv.height)
        g.drawImage(a, 0, 0)
      },
    }
    m.io = new IntersectionObserver((e) => {
      m.on = e[0].isIntersecting
      if (m.on && !mkr) mkr = requestAnimationFrame(mkl)
    })
    m.io.observe(el)
    new ResizeObserver(m.size).observe(el)
    if (document.fonts) document.fonts.ready.then(m.size)
    MK.add(m)
    m.size()
    return m
  }
  new MutationObserver(() => {
    MK.forEach((m) => m.draw(performance.now()))
    glow && glow.draw()
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] })
  /* the color behind it. A page that was waiting on its check already has one (wait.js), and it's kept */
  const live = AX.live && AX.live.hold ? AX.live : null
  let glow = (AX.live && AX.live.glow) || null
  const behind = (m, r, late) => {
    const b = $('.glow', m)
    if (!b) return
    if (!glow) glow = new AX.Glow(P.micro(r))
    glow.mount(b, late ? '' : r.grade, P.micro(r))
  }
  /* the answers land on a card: its cells turn over one by one, the count climbs, and each one sends a ring through the field */
  const land = async (card, ok = () => true) => {
    const B = $$('.cells button', card),
      n = $('.gn b', card),
      end = n.textContent
    let up = 0
    card.classList.add('landing')
    B.forEach((b) => b.classList.add('off'))
    for (const b of B) {
      if (!ok()) return false
      b.classList.remove('off')
      n.textContent = b.classList.contains('pass') ? ++up : up
      if (glow) glow.ring(b, !b.classList.contains('pass'))
      await wait(92)
    }
    if (!ok()) return false
    n.textContent = end
    card.classList.remove('landing')
    return true
  }

  /* ---------- home ---------- */
  let runHome = null,
    busy = false
  if ($('#home')) {
    const slab = $('#slab'),
      T = $('#st'),
      cbox = $('#slab-c'),
      pre = $('#slab-t'),
      dEl = $('#slab-d'),
      note = $('#slab-n'),
      size = (r) =>
        `<span><b>200</b> text/markdown</span><span>${(new Blob([P.markdown(r)]).size / 1024).toFixed(1)} KB</span><span>${r.requests || r.evidence.items.length} requests</span>`
    let id = 0,
      cur = null
    const tabs = () => $$('button', T),
      pick = (d) =>
        tabs().forEach((b) => {
          const on = b.dataset.d === d
          b.setAttribute('aria-selected', on)
          b.tabIndex = on ? 0 : -1
        })
    /* a report arrives: the cells turn over one by one while the answer prints beside them */
    const arrive = async (r, still) => {
      const me = ++id
      cur = r
      const h = host(r)
      dEl.textContent = h
      cbox.innerHTML = P.card(r, { go: 1 })
      $$('.goo', cbox).forEach(goo)
      const card = $('.gcard', cbox)
      pre.innerHTML = P.answer(r)
      pre.scrollTop = 0
      slab.style.minHeight = ''
      letter($('.gl', card), !still)
      if (glow) {
        glow.scan(false)
        glow.words(P.micro(r))
        glow.set(r.grade, false, card)
      }
      const ls = $$('.l', pre)
      wire(card, r, answers(pre))
      note.innerHTML = size(r)
      tidy(cbox)
      if (still || reduced) return
      ls.forEach((l) => (l.style.opacity = 0))
      const print = (async () => {
        for (let i = 0; i < ls.length; i++) {
          if (me !== id) return
          ls[i].style.opacity = ''
          ls[i].classList.add('ln')
          if (i < 34) await wait(16)
        }
      })()
      if (!(await land(card, () => me === id))) return
      await print
    }
    const open = (d) => {
      const s = tabs().find((b) => b.dataset.d === d)
      if (!s) return
      pick(d)
      arrive(s._r || DATA[d])
    }
    T.addEventListener('click', (e) => {
      const b = e.target.closest('button')
      if (b) open(b.dataset.d)
    })
    T.addEventListener('keydown', (e) => {
      const B = tabs(),
        i = B.indexOf(document.activeElement),
        d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
      if (i >= 0 && d) {
        e.preventDefault()
        const n = B[(i + d + B.length) % B.length]
        n.focus()
        n.click()
      }
    })
    $('#slab-copy').onclick = (e) => copy(e.currentTarget, 'curl https://api.qa/' + dEl.textContent)
    more(pre.parentElement, pre, $('#slab-m'))
    const first = Object.values(DATA)[0]
    cur = first
    wire($('.gcard', cbox), cur, answers(pre))
    note.innerHTML = size(cur)
    behind($('#home'), cur)
    if (location.hash.slice(1)) letter($('.gl', cbox))
    else arrive(cur)
    /* someone typed a domain. Its check runs here: the card empties and the window prints each request as the check makes it
       (asks.js, the same as on a report's own page). When the report is ready the page moves into it, at that domain's address.
       Nothing is added here: the three reports above are the home page's own */
    let asking = false
    runHome = async (d, btn) => {
      if (busy) return
      /* our own report is never a saved one, so asking here and then again on its page would be two checks */
      if (d === 'api.qa') return visit(d)
      busy = true
      btn && btn.setAttribute('aria-busy', 'true')
      /* only a check that's really being made is shown being made. A report that's already saved comes back at once, and
         then the page goes straight to it without emptying the card for a moment first */
      const show = () => {
        if (asking) return
        asking = true
        ++id
        pick(d)
        dEl.textContent = d
        note.textContent = 'Asking'
        if (glow) {
          glow.set('', false, cbox)
          glow.scan(true)
        }
        if (innerWidth > 940 && !slab.style.minHeight) slab.style.minHeight = slab.offsetHeight + 'px'
        cbox.innerHTML = `<article class="gcard pp wait"><header><span class="raw">api.qa/${esc(d)}</span></header><div class="gtop"><div class="gl"><b>?</b></div><p class="gn"><b>–</b><span>of 10</span></p></div><div class="cells">${'<i></i>'.repeat(10)}</div><p class="gsay">Asking ${esc(d)}. This takes a few seconds.</p></article>`
        tidy(cbox)
        pre.innerHTML = ''
        /* the window should be in sight, since the requests print down it, and the line with the form above it is never
           left half under the bar.
           Side by side: the page moves down only until the window's foot is in view, and never past the point where
           that line clears the bar. On a short screen the window's foot runs off the bottom instead, and its lines,
           which print from the top, are still all there to read.
           One above the other, with the bar floating: the card and the window can't both be seen with that line clear,
           so the bar goes while the check runs (`tuck`) and the card takes the top of the screen.
           A phone: its bar is the full width, and the form sits clear below it */
        const at = slab.getBoundingClientRect(),
          line = $('.hsub', $('#home')),
          how = reduced ? 'auto' : 'smooth'
        if (small()) to(slab)
        else if (innerWidth <= 940 || !line) {
          const y = clamp(scrollY + at.top - 16, 0, root.scrollHeight - innerHeight)
          tuck(y)
          scrollTo({ top: y, behavior: how })
        } else {
          const clear = line.getBoundingClientRect().top - 84,
            foot = at.bottom - innerHeight + 16,
            by = Math.min(clear, Math.max(foot, 0))
          if (Math.abs(by) > 1) {
            navHold(900)
            scrollBy({ top: by, behavior: how })
            /* from far down the page what's above that line can settle at another height on the way up: once the
               page has stopped, the line is looked at again and put clear if it isn't */
            const rest = () => {
              removeEventListener('scrollend', rest)
              clearTimeout(t)
              const top = line.getBoundingClientRect().top
              if (asking && top < 83) scrollBy({ top: top - 84, behavior: how })
            }
            const t = setTimeout(rest, 1600)
            addEventListener('scrollend', rest)
          }
        }
      }
      /* a connection slow enough to keep even the first of it back is a wait too */
      const late = setTimeout(show, 700)
      /* the page a browser would get, read as it arrives: the requests first, the report at the end */
      const hear = AX.asks(pre, note)
      try {
        const res = await fetch('/' + d, { headers: { accept: 'text/html', 'x-watch': '1' }, cache: 'no-store' })
        if (res.ok && res.body) {
          const from = res.body.getReader(),
            text = new TextDecoder(),
            told = /AXW\((\[.*?\])\)<\/script>/g
          let all = '',
            at = 0
          for (;;) {
            const { done, value } = await from.read()
            if (done) break
            all += text.decode(value, { stream: true })
            if (!asking && all.includes('id="wait"')) show()
            told.lastIndex = at
            for (let m; (m = told.exec(all)); ) {
              at = told.lastIndex
              hear(JSON.parse(m[1]))
            }
          }
        }
      } catch (e) {}
      clearTimeout(late)
      /* it's ready, so on to the page that has it */
      visit(d, true)
    }
    /* back from that report: a browser can bring this page back as it was left, so it's put back to its own first report */
    addEventListener('pageshow', (e) => {
      if (!e.persisted || !busy) return
      busy = false
      if (!asking) return
      asking = false
      if (glow) glow.scan(false)
      slab.style.minHeight = ''
      pick(host(first))
      arrive(first, true)
    })

    /* point at a check and the panel beside it shows what a good answer looks like */
    const Q = $$('#qs a'),
      tr = $('#tr'),
      trB = $('#tr-b')
    let on = -1,
      printing = 0
    const code = (c) => `<b>${esc(c.ask)}</b>\n\n<span class="st">${esc(c.ex[0])}</span>\n\n${P.paint(c.ex.slice(1).join('\n'))}`
    const look = async (i) => {
      if (i === on) return
      on = i
      Q.forEach((l, j) => l.classList.toggle('at', j === i))
      const me = ++printing,
        lines = code(CHECKS[i]).split('\n')
      trB.textContent = `${i + 1} of 10`
      tr.innerHTML = ''
      for (const l of lines) {
        if (me !== printing) return
        tr.insertAdjacentHTML('beforeend', l + '\n')
        await wait(20)
      }
    }
    Q.forEach((l, i) => {
      l.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') look(i)
      })
      l.addEventListener('focus', () => look(i))
    })
    look(0)

    /* the grade: ten points, one lie, and the only 3D thing on the site */
    {
      const m = $('#meter'),
        C = $$('i', m),
        nEl = $('#s-n'),
        gEl = $('#s-g'),
        box = $('#score'),
        LD = $$('#lad li'),
        ORD = ['F', 'D', 'C', 'B', 'A', 'A+']
      let pts = 10,
        lie = 0,
        g = '',
        touched = false,
        gl = null
      const paint3d = () => {
        if (gl) {
          gl.tint('hero', GC[g])
          gl.forms.hero.show([line], g)
        }
      }
      const line = CHECKS.map((c) => c.ask.split('\n')[0].replace('GET ', '') + ' ' + c.q.replace(/\?/, '')).join(' · ') + ' · '
      const set = () => {
          const raw = gradeFor(pts),
            now = lie && ORD.indexOf(raw) > 2 ? 'C' : raw
          C.forEach((c, i) => c.classList.toggle('on', i < pts))
          nEl.textContent = `${pts} of 10`
          m.setAttribute('aria-valuenow', pts)
          m.setAttribute('aria-valuetext', `${pts} of 10, grade ${now}`)
          LD.forEach((l) => {
            l.classList.toggle('at', l.dataset.g === now)
            l.classList.toggle('cap', !!lie && ORD.indexOf(l.dataset.g) > 2)
          })
          box.dataset.g = now
          if (now !== g) {
            g = now
            retype(gEl, now)
            paint3d()
          }
        },
        pt = (n) => {
          pts = clamp(Math.round(n), 0, 10)
          set()
        }
      set()
      /* the 3D letter and three.js load when this section is about to come into view, and the page is fine if they never do */
      new IntersectionObserver(
        (E, o) => {
          if (!E.some((e) => e.isIntersecting)) return
          o.disconnect()
          import('./engine.js')
            .then(() => {
              gl = AX.gl
              if (!gl) return
              const N = ['llms.txt', 'agents.json', 'icp.json', 'text first', 'openapi', 'mcp', 'no key', '402', 'links', 'trust']
              gl.orbit(
                'hero',
                CHECKS.map((c, i) => ({ name: N[i] || c.id, category: i })),
                CHECKS.map((c, i) => i),
              )
              gl.lead('hero')
              paint3d()
            })
            .catch(() => root.classList.add('no-gl'))
        },
        { rootMargin: '900px 0px' },
      ).observe($('#stage-hero'))
      const drag = (e) => {
        touched = true
        const r = m.getBoundingClientRect()
        pt(Math.ceil(((e.clientX - r.left) / r.width) * 10))
      }
      m.addEventListener('pointerdown', (e) => {
        m.setPointerCapture(e.pointerId)
        drag(e)
      })
      m.addEventListener('pointermove', (e) => {
        if (m.hasPointerCapture(e.pointerId)) drag(e)
      })
      m.addEventListener('keydown', (e) => {
        const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -10, End: 10 }[e.key]
        if (d) {
          e.preventDefault()
          touched = true
          pt(pts + d)
        }
      })
      $$('#lad button').forEach(
        (b) =>
          (b.onclick = () => {
            touched = true
            pt(+b.dataset.n)
          }),
      )
      bind($('#lie-t'), (i) => {
        touched = true
        lie = i
        set()
      })
      /* seen for the first time, it shows what a lie does, once */
      if (!reduced)
        new IntersectionObserver(
          (E, o) => {
            if (E[0].isIntersecting) {
              o.disconnect()
              setTimeout(() => {
                if (!touched) {
                  $$('#lie-t button')[1].click()
                  touched = false
                  setTimeout(() => {
                    if (!touched) $$('#lie-t button')[0].click()
                  }, 3600)
                }
              }, 2600)
            }
          },
          { threshold: 0.6 },
        ).observe($('.gm'))
    }

    /* forge it: type over a signed report and its seal stops matching */
    {
      const ta = $('#fg'),
        TXT = 'apis.ax\nGrade A\n9 of 10\n29 December 2026\n\n21 requests\nReport f6ffae108f9b5b5b',
        signed = sha(TXT),
        S = Seal($('#fg-c'), signed),
        st = $('#fg-s')
      ta.value = TXT
      let me = 0
      const check = () => {
        const ok = ta.value === TXT
        S.set(sha(ta.value))
        if (st.dataset.ok !== String(ok)) {
          st.dataset.ok = ok
          st.innerHTML = ok
            ? 'The seal matches.<br>This is the report we signed.'
            : 'The seal is broken.<br>This isn’t the report we signed.'
        }
      }
      check()
      ta.addEventListener('input', () => {
        me++
        check()
      })
      const edit = async () => {
        const id = ++me
        for (const [find, at, del, ins] of [
          ['Grade A\n', 7, 0, '+'],
          ['\n9 of 10', 1, 1, '10'],
        ]) {
          const i = ta.value.indexOf(find)
          if (i < 0) continue
          let v = ta.value.slice(0, i + at) + ta.value.slice(i + at + del)
          if (del) {
            ta.value = v
            check()
            await wait(160)
          }
          for (let k = 1; k <= ins.length; k++) {
            if (id !== me) return
            ta.value = v.slice(0, i + at) + ins.slice(0, k) + v.slice(i + at)
            check()
            await wait(160)
          }
        }
      }
      $('#fg-a').onclick = () => edit()
      $('#fg-x').onclick = () => {
        me++
        ta.value = TXT
        check()
      }
    }

    const say = (t) =>
      t
        .split('\n')
        .map((l) => l && `<em class="say">${esc(l)}</em>`)
        .join('\n')
    Term($('#term'), {
      pick: () =>
        `<b>curl -H 'accept: application/json' https://api.qa/${esc(host(first))}</b>\n\n${P.paint(J({ $type: 'VerificationReport', target: first.target, grade: first.grade, axScore: { points: first.axScore.points, max: first.axScore.max }, attested: first.attested }))}\n\n${say('Read the grade first. Connect only if it’s good enough for the job.')}`,
      build: () =>
        say('Before you tell me the API is finished, grade it:\n\n') +
        '<b>npx autonomous-qa http://localhost:8787</b>' +
        say(
          '\n\nFix every no, and run it again. Don’t publish anything that isn’t true to turn a no into a yes: that caps the grade at a C.\n\nWhen it’s deployed, run:\n\n',
        ) +
        '<b>curl https://api.qa/&lt;your-domain&gt;</b>' +
        say('\n\nFinished means an A or better from api.qa. Your own tests passing doesn’t count.'),
      ship: () =>
        '<b>npx autonomous-qa spec-digest spec.json</b>\n' +
        say('Gives you the fingerprint of your own rules. Keep it somewhere the agent can’t edit.\n\n') +
        '<b>npx autonomous-qa verify https://your-domain.com \\\n  --spec spec.json \\\n  --expect-digest &lt;fingerprint&gt;</b>\n' +
        say('Exits with 0 only when everything in your rules passes.\nIf spec.json changes by one letter, nothing runs.'),
      tool: () =>
        say('Add this to your agent’s MCP settings.\n\n') +
        P.paint(P.MCP) +
        say('\n\nIt gets three tools:\n\n') +
        '<b>verify_domain</b>' +
        esc('  Grades a domain\n') +
        '<b>discover_domain</b>' +
        esc('  Lists what a domain has for agents\n') +
        '<b>verify_pinned_spec</b>' +
        esc('  Checks a domain against your rules'),
    }).run(true)
    if ($('#wat-t'))
      bind($('#wat-t'), (i) => {
        $('#wat-s').dataset.file = i ? 'Sent to your webhook' : 'POST https://api.qa/monitors'
        $('#wat-s pre').innerHTML = P.paint(i ? P.WATCH_GET : P.WATCH_SEND)
      })
  }
  /* in the dark both materials are dark, so the letters have to carry the join */
  const EDGE = { fill: PAPER, under: DK, text: () => (AX.dark() ? '#8B8A84' : ''), knock: () => (AX.dark() ? '#8B8A84' : '#232323') }
  const tear = (c) =>
    c._e ||
    (c._e = AX.edge(
      c,
      WORDS,
      c.classList.contains('foot')
        ? { fill: DK, under: PAPER, last: true, text: EDGE.text, knock: () => (AX.dark() ? '#8B8A84' : '#EFEEE9') }
        : { ...EDGE, up: c.classList.contains('up') },
    ))
  const hook = (f) => {
    if (f._h) return
    f._h = 1
    f.addEventListener('submit', (e) => {
      e.preventDefault()
      const i = $('input', f),
        d = domain(i.value)
      if (!d) {
        i.focus()
        i.setAttribute('aria-invalid', 'true')
        i.value = ''
        i.placeholder = 'Such as api.qa'
        return
      }
      i.removeAttribute('aria-invalid')
      i.value = d
      if (phone()) i.blur()
      if (runHome) {
        $('#dom').value = d
        runHome(d, $('.goo', f))
      } else {
        $('.goo', f).setAttribute('aria-busy', 'true')
        visit(d)
      }
    })
  }
  /* whatever a new page brings with it */
  const fold = (m) =>
    $$('.fold6 details', m).forEach((d) => {
      d.open = !phone()
    })
  /* Code windows. Code keeps its lines, so a window scrolls sideways as well as down, and fades on whichever side has more.
   On a phone a window shows all of its code if it's near the limit, scrolls if it's past it, and gets a Show more only when it's really long */
  function cue(p) {
    p.toggleAttribute('data-more', p.scrollHeight - p.scrollTop - p.clientHeight > 6)
    p.toggleAttribute('data-side', p.scrollWidth - p.scrollLeft - p.clientWidth > 6)
  }
  const WIN = '.gterm,.snip,.screen',
    cues = new ResizeObserver((e) => e.forEach((x) => cue(x.target))),
    grown = new MutationObserver((l) =>
      new Set(l.map((m) => (m.target.closest ? m.target : m.target.parentElement).closest('pre'))).forEach((p) => {
        if (!p) return
        cue(p)
        const b = p.closest(WIN)
        clearTimeout(p._t)
        p._t = setTimeout(() => {
          b && shut(b)
          b && tall(b)
          cue(p)
        }, 60)
      }),
    )
  function shut(b) {
    const m = $('.gmore', b)
    b.classList.remove('all')
    if (m) {
      m.textContent = 'Show more'
      m.setAttribute('aria-expanded', 'false')
    }
  }
  function more(box, p, b) {
    b.type = 'button'
    b.className = 'gmore'
    b.textContent = 'Show more'
    b.setAttribute('aria-expanded', 'false')
    b.onclick = () => {
      if (box.classList.contains('all')) {
        shut(box)
        p.scrollTop = 0
        if (box.getBoundingClientRect().top < 60) to(box)
      } else {
        box.classList.add('all')
        b.textContent = 'Show less'
        b.setAttribute('aria-expanded', 'true')
      }
      cue(p)
    }
    return b
  }
  function tall(b) {
    const p = $('pre', b)
    if (!p || !p.offsetParent || b.classList.contains('all')) return
    b.classList.remove('full', 'clip')
    if (!phone()) return
    const cap = parseFloat(getComputedStyle(p).maxHeight),
      h = p.scrollHeight
    if (h <= cap * 1.2) b.classList.add('full')
    else if (h > cap * (b.matches('.gterm') ? 1.2 : 2)) {
      if (!$('.gmore', b)) b.append(more(b, p, document.createElement('button')))
      b.classList.add('clip')
    }
  }
  function windows(m) {
    $$('.gterm pre,.snip pre,.screen pre,.ev pre,.btn.raw>span', m).forEach((p) => {
      if (!p._w) {
        p._w = 1
        p.addEventListener('scroll', () => cue(p), { passive: true })
        cues.observe(p)
        if (p.matches('pre')) {
          grown.observe(p, { childList: true, subtree: true })
          if (!p.hasAttribute('tabindex')) p.tabIndex = 0
        }
      }
      cue(p)
    })
  }
  const clip = (m) => {
    $$(WIN, m).forEach(tall)
    windows(m)
  }
  /* the headline is as wide as the page. If anything makes the text larger than it was set, it's brought back until it fits */
  const fit = () =>
    $$('.hh h1').forEach((h) => {
      h.style.fontSize = ''
      const pc = getComputedStyle(h.parentElement),
        cw = h.parentElement.clientWidth - parseFloat(pc.paddingLeft) - parseFloat(pc.paddingRight)
      for (let i = 0; i < 5 && h.offsetParent; i++) {
        const r = document.createRange()
        r.selectNodeContents(h)
        const n = r.getBoundingClientRect().width
        const w = cw * 1.025
        if (n <= w) break
        h.style.fontSize = (((parseFloat(h.style.fontSize || getComputedStyle(h).fontSize) * w) / n) * 0.995).toFixed(2) + 'px'
      }
    })
  fit()
  document.fonts.ready.then(fit)
  addEventListener('load', () => setTimeout(fit, 300))
  new ResizeObserver(fit).observe($('.hh') || document.body)
  let foldW = innerWidth
  addEventListener('resize', () => {
    if (innerWidth === foldW) return
    foldW = innerWidth
    fold(document)
    clip(document)
  })
  const dress = (m) => {
    fold(m)
    requestAnimationFrame(() => clip(m))
    $$('.goo', m).forEach((b) => b.classList.contains('g') || goo(b))
    $$('form[data-run]', m).forEach(hook)
    $$('.edge', m).forEach(tear)
    const ct = $('#cmp-t', m)
    if (ct && !ct._b) {
      ct._b = 1
      bind(ct, (i) => {
        $('#cmp', m).dataset.on = i
      })
    }
    const js = $('.tocs select', m)
    if (js)
      js.onchange = () => {
        const x = document.getElementById(js.value)
        js.selectedIndex = 0
        if (x) {
          to(x)
          const h = $('h2', x)
          if (h) {
            h.tabIndex = -1
            h.focus({ preventScroll: true })
          }
        }
      }
  }
  dress(document)

  /* a report stays saved for a few minutes, in seconds */
  const SAVED = 300

  /* ---------- a report ---------- */
  let cur = null
  function mount(r, late) {
    cur = r
    const m = $('#report'),
      h = host(r)
    dress(m)
    wire($('.gcard', m), r)
    if (!late) letter($('.gl', m), true)
    behind(m, r, late)
    const fix = $('#rp-fix'),
      link = $('#rp-link')
    if (fix) fix.onclick = () => copy(fix, prompt(r))
    if (link) link.onclick = () => copy(link, 'https://api.qa/' + h)
    /* a new run inside the first few minutes would only show this same report, so the button says when it can */
    $$('#rp-again,[data-again]').forEach(
      (b) =>
        (b.onclick = async () => {
          const left = SAVED - (Date.now() - Date.parse(r.verifiedAt)) / 1000,
            sp = $('span', b)
          if (left > 0 && h !== 'api.qa') {
            if (b._w) return
            b._w = 1
            const was = sp.textContent
            b.style.minWidth = b.offsetWidth + 'px'
            await retype(sp, left > 90 ? `In ${Math.ceil(left / 60)} minutes` : `In ${Math.ceil(left)} seconds`)
            await wait(1800)
            await retype(sp, was)
            b._w = 0
            return
          }
          b.setAttribute('aria-busy', 'true')
          visit(h)
        }),
    )
    if ($('#rp-f'))
      bind($('#rp-f'), (i) => {
        $('#rp-l').classList.toggle('noes', !!i)
        tidy(m)
      })
    Seal($('#rp-c'), r.attestation ? r.attestation.reportDigest : r.discovery.evidenceDigest)
    tidy(m)
    clip(m)
  }

  /* ---------- the switch: this page as an agent reads it ----------
   It's the answer this same address gives to curl. It's fetched the first time someone asks to see it */
  const wv = $('#wipe')
  let wf = null,
    wp = 0
  const W8 = WORDS.toUpperCase(),
    wipe = async (swap) => {
      if (reduced) return swap()
      wv.style.display = 'block'
      wp = 0
      if (!wf)
        wf = F(wv, {
          cw: () => (phone() ? 13 : 16),
          ch: () => (phone() ? 24 : 28),
          A: '#232323',
          B: '#EFEEE9',
          fn(x, y, t, f) {
            const e = hash(x, y) * 0.42 + (1 - y / f.rows) * 0.3 + noise(x * 0.12, y * 0.2 + wp) * 0.28,
              on = wp <= 1 ? e < wp * 1.02 : e > (wp - 1) * 1.02
            f.b = on ? 1 : 0
            if (on && hash(x * 3, y) > 0.55) {
              f.c = ci(W8[(x + y * 97) % W8.length])
              f.a = 5
            }
          },
        })
      wf.size()
      const go = async (a, b, ms) => {
        const t0 = performance.now()
        for (;;) {
          const k = clamp((performance.now() - t0) / ms, 0, 1)
          wp = a + (b - a) * k
          wf.paint(performance.now() / 1000)
          if (k === 1) return
          await new Promise(requestAnimationFrame)
        }
      }
      await go(0, 1, 360)
      swap()
      await new Promise(requestAnimationFrame)
      await go(1, 2, 400)
      wv.style.display = 'none'
    }

  let source = ''
  const here = 'https://api.qa' + location.pathname
  AX.reading = () => ({ url: here, md: source })
  const read = async () => {
    if (cur) return P.markdown(cur)
    try {
      return await (await fetch(location.pathname, { headers: { accept: 'text/markdown' } })).text()
    } catch (e) {
      return `# This page didn’t load\n\nYou can read it with: curl ${here}\n`
    }
  }
  view.onclick = async () => {
    if (AX.ui.busy() || view._w) return
    const on = root.dataset.view !== 'agent'
    view._w = 1
    view.setAttribute('aria-checked', on)
    if (on && !source) source = (await read()).trim()
    wipe(() => setView(on))
    view._w = 0
  }

  /* ---------- start ---------- */
  const main = $('#home,#report,#page')
  AX.page = main.id
  AX.name = main.id === 'page' ? main.dataset.page : main.id === 'report' ? 'report' : ''
  onScroll()
  if ($('#rp-data')) mount(JSON.parse($('#rp-data').textContent), !!live)
  else if ($('.rh .glow', main)) {
    /* a report page with no report on it: the same field behind it, in no grade's color, set in the ten questions */
    if (!glow) glow = new AX.Glow(WORDS)
    glow.mount($('.rh .glow', main), '', WORDS)
    glow.scan(false)
  }
  /* ---------- a report that was kept ----------
   One of the home page's own reports is sent the moment it's asked for, as it was last kept, so nobody waits for a check
   to read it (src/worker.ts, "1b"). It says how old it is and that it's being checked again, and this asks for the new
   one: the same request the home page's form makes. When it comes it takes the old one's place where it stands, with the
   page where the reader had it. If the check fails, or nothing answers, the kept one stays, under its own date */
  const old = (t) => {
    const m = Math.max(1, Math.round((Date.now() - Date.parse(t)) / 60000)),
      n = m < 60 ? m : m < 2880 ? Math.round(m / 60) : Math.round(m / 1440),
      u = m < 60 ? 'minute' : m < 2880 ? 'hour' : 'day'
    /* a phone's line has room for the short form only, and the line mustn't turn: it would push the page down, then let it back up */
    return phone() ? `${n}${u[0]} old` : `${n} ${u}${n === 1 ? '' : 's'} old`
  }
  const again = async (was) => {
    const h = host(was),
      note = document.createElement('span')
    note.className = 'ag'
    note.setAttribute('role', 'status')
    note.textContent = `${old(was.verifiedAt)}, checking again`
    $('#report .crumb').append(note)
    let doc = null
    try {
      /* someone else may have it being checked this second: then it's asked for again shortly, a few times at most */
      for (let i = 0; i < 4 && !doc; i++) {
        const res = await fetch('/' + h, { headers: { accept: 'text/html', 'x-watch': '1' }, cache: 'no-store' })
        if (res.status === 429) await wait(clamp((Number(res.headers.get('retry-after')) || 2) * 1000, 1000, 8000))
        else if (res.ok) doc = new DOMParser().parseFromString(await res.text(), 'text/html')
        else break
      }
    } catch (e) {
      doc = null
    }
    const next = doc && $('main#report', doc),
      data = doc && $('#rp-data', doc),
      r = next && data ? JSON.parse(data.textContent) : null
    if (!r || !(Date.parse(r.verifiedAt) > Date.parse(was.verifiedAt))) return note.remove()
    const put = () => {
      const m = $('#report'),
        y = scrollY,
        open = $$('details', m).map((d) => d.open),
        on = $$('.rtop .cells button', m).findIndex((b) => b.classList.contains('on')),
        same = r.grade === was.grade
      m.replaceWith(next)
      $('#rp-data').textContent = data.textContent
      document.title = next.dataset.title || doc.title
      source = ''
      /* the same grade is simply there. A new one is drawn in, so it's seen to have changed */
      mount(r, same)
      if (same) {
        letter($('.gl', next))
        if (glow) glow.set(r.grade, true)
      }
      const D = $$('details', next)
      if (D.length === open.length) D.forEach((d, i) => (d.open = open[i]))
      if (on >= 0) $$('.rtop .cells button', next)[on]?.click()
      scrollTo({ top: y, behavior: 'instant' })
    }
    /* someone reading it the way an agent does is left to: the page changes when they're back */
    if (root.dataset.view !== 'agent') return put()
    const seen = new MutationObserver(() => {
      if (root.dataset.view === 'agent') return
      seen.disconnect()
      put()
    })
    seen.observe(root, { attributes: true, attributeFilter: ['data-view'] })
  }
  if (self.AXagain && cur && main.id === 'report') again(cur)
  /* ---------- a check that was running ----------
   wait.js showed it being asked, and it's still on the screen, lying over the page that has just arrived under it.
   The report is ready, so it's shown: what was said about the wait goes, and the report is there. Someone who watched
   the check for a while sees the answers land on the card, as on the home page. After a short one the report is simply there */
  if (live) {
    const w = $('#wait'),
      card = $('.rtop .gcard', main),
      watched = performance.now() - live.at > 1200
    ;(async () => {
      try {
        /* the field is behind the new page now, so the wait lets it through */
        root.classList.add('handing')
        w.classList.add('out')
        await wait(120)
      } finally {
        /* the name and the card are on both pages, not always at the same height: each starts where the wait had it and settles */
        const same = ['.crumb', 'h1', '.rtop .gcard'].map((q) => [$(q, main), $(q, w)]).map(([to, from]) => [to, from && to ? from.getBoundingClientRect().top - to.getBoundingClientRect().top : 0])
        w.remove()
        root.classList.remove('live', 'landed', 'handing')
        main.classList.add('in')
        for (const [el, dy] of same) if (el && Math.abs(dy) > 1 && Math.abs(dy) < 400) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' })
        if (glow) glow.scan(false)
        if (cur) {
          letter($('.gl', card), true)
          if (glow) glow.set(cur.grade, false, card)
          if (watched) land(card)
        }
      }
    })()
  }
  if (main.id === 'home')
    document.addEventListener('click', (e) => {
      if (!e.target.closest('a[href="/"]') || e.metaKey || e.ctrlKey || e.shiftKey) return
      e.preventDefault()
      scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    })
  /* back from another page: a browser can bring this one back as it was left, button still busy */
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return
    $$('[aria-busy]').forEach((b) => b.removeAttribute('aria-busy'))
    /* and it no longer moves into the next page: that was for the report it went to (`visit`) */
    $('#moves')?.remove()
  })
}
