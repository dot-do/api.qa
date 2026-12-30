/* cells.js: a grid of character cells. Each cell is a letter, a filled block, or a block with
   the letter knocked out. Only cells that change are redrawn, so a full-width field stays cheap. */
{
  const AX = window.AX,
    GL = [...Array(95)].map((_, i) => String.fromCharCode(32 + i)).concat('·', '—', '…', '→', '×', '░')
  AX.ci = (c) => {
    const k = c.charCodeAt(0)
    if (k >= 32 && k < 127) return k - 32
    const i = GL.indexOf(c, 95)
    return i < 0 ? 0 : i
  }
  AX.hash = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
    return s - Math.floor(s)
  }
  AX.noise = (x, y) => {
    const X = Math.floor(x),
      Y = Math.floor(y),
      f = x - X,
      k = y - Y,
      u = f * f * (3 - 2 * f),
      v = k * k * (3 - 2 * k),
      h = AX.hash
    return (h(X, Y) * (1 - u) + h(X + 1, Y) * u) * (1 - v) + (h(X, Y + 1) * (1 - u) + h(X + 1, Y + 1) * u) * v
  }
  const all = new Set()
  let raf = 0
  const loop = (t) => {
    raf = 0
    let on = false
    for (const f of all)
      if (f.on) {
        on = true
        if (t - f.last >= f.ms) {
          f.last = t
          f.paint(t / 1000)
        }
      }
    if (on && !document.hidden) raf = requestAnimationFrame(loop)
  }
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(loop)
  }
  document.addEventListener('visibilitychange', kick)
  AX.Field = class {
    constructor(cv, o) {
      Object.assign(this, {
        cv,
        o,
        g: cv.getContext('2d'),
        on: false,
        last: 0,
        ms: 1000 / (o.fps || 16),
        b: 0,
        c: 0,
        a: 15,
        hov: 0,
        over: false,
        mx: -99,
        my: -99,
      })
      this.size()
      new ResizeObserver(() => {
        this.size()
        this.paint(3)
      }).observe(cv)
      new IntersectionObserver((e) => {
        this.on = e[0].isIntersecting && !AX.reduced
        if (this.on) kick()
      }).observe(cv)
      if (document.fonts)
        document.fonts.ready.then(() => {
          this.size()
          this.paint(3)
        })
      all.add(this)
      addEventListener(
        'pointermove',
        (e) => {
          if (!this.on || !this.cols) return
          const r = cv.getBoundingClientRect()
          this.mx = (e.clientX - r.left) / this.cw
          this.my = (e.clientY - r.top) / this.ch
          this.over = this.mx > 0 && this.my > 0 && this.mx < this.cols && this.my < this.rows
        },
        { passive: true },
      )
    }
    size() {
      const { cv, o } = this,
        d = Math.min(2, devicePixelRatio || 1)
      if (!cv.clientWidth) {
        this.cols = this.rows = 0
        return
      }
      const cw = o.cw(),
        ch = o.ch()
      this.d = d
      this.W = Math.round(cw * d)
      this.H = Math.round(ch * d)
      this.cw = this.W / d
      this.ch = this.H / d
      const w = cv.clientWidth,
        h = cv.clientHeight
      if (!w || !h || !this.W || !this.H) {
        this.cols = this.rows = 0
        return
      }
      this.cols = Math.ceil(w / this.cw)
      this.rows = Math.max(1, Math[o.fit || 'ceil'](h / this.ch))
      cv.width = Math.round(w * d)
      cv.height = Math.round(h * d)
      this.st = new Int32Array(this.cols * this.rows).fill(-1)
      this.heat = new Float32Array(this.cols * this.rows)
      this.A = typeof o.A === 'function' ? o.A() : o.A
      this.B = typeof o.B === 'function' ? o.B() : o.B
      this.A2 = typeof o.A2 === 'function' ? o.A2() : o.A2
      this.A3 = typeof o.A3 === 'function' ? o.A3() : o.A3
      const at = (this.at = document.createElement('canvas')),
        G = GL.length
      at.width = this.W * G
      at.height = this.H * 2
      const g = at.getContext('2d')
      g.font = `500 ${Math.round(Math.min(ch * 0.74, cw * 1.52) * d)}px "Geist Mono",ui-monospace,monospace`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      ;[(o.T && o.T()) || this.A, this.B].forEach((c, r) => {
        g.fillStyle = c
        GL.forEach((l, i) => g.fillText(l, (i + 0.5) * this.W, (r + 0.54) * this.H))
      })
      if (o.size) o.size(this)
    }
    paint(t) {
      if (!this.cols) return
      const { g, W, H, cols, rows, st, o, heat } = this
      this.hov += ((this.over ? 1 : 0) - this.hov) * 0.16
      if (o.pre) o.pre(this, t)
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x
          this.b = 0
          this.c = 0
          this.a = 15
          o.fn(x, y, t, this, i)
          if (heat[i] > 0.01) heat[i] *= 0.9
          const s = (this.b << 16) | (this.c << 8) | this.a
          if (s === st[i]) continue
          const X = x * W,
            Y = y * H
          if (st[i] !== 0) g.clearRect(X, Y, W, H)
          st[i] = s
          if (this.b) {
            g.fillStyle = this.b === 3 ? this.A3 : this.b === 2 ? this.A2 : this.A
            g.fillRect(X, Y, W, H)
          }
          if (this.c && this.a) {
            g.globalAlpha = this.a / 15
            g.drawImage(this.at, this.c * W, this.b ? H : 0, W, H, X, Y, W, H)
            g.globalAlpha = 1
          }
        }
    }
    warm(r = 5, v = 1) {
      if (!this.over && !(this.my > -r && this.my < this.rows + r && this.mx > 0 && this.mx < this.cols)) return
      const { heat, cols, rows, mx, my, cw, ch } = this,
        k = cw / ch
      for (let y = Math.max(0, (my - r) | 0); y < Math.min(rows, my + r + 1); y++)
        for (let x = Math.max(0, (mx - r / k) | 0); x < Math.min(cols, mx + r / k + 1); x++) {
          const d = Math.hypot((x - mx) * k, y - my) / r
          if (d < 1) heat[y * cols + x] = Math.max(heat[y * cols + x], (1 - d) * v)
        }
    }
  }
  AX.refields = () => {
    for (const f of all) {
      f.size()
      f.paint(performance.now() / 1000)
    }
  }
  /* a word set in cells: 2 where a cell is mostly inside a letter, 1 where it only touches one */
  AX.raster = (f, str, o = {}) => {
    const X = 4,
      Y = 6,
      w = f.cols * X,
      h = f.rows * Y,
      m = new Uint8Array(f.cols * f.rows)
    if (!w || !h) return m
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d', { willReadFrequently: true }),
      ax = X / f.cw,
      ay = Y / f.ch
    g.font = `600 100px ${o.font || 'Geist,Arial,sans-serif'}`
    const tw = g.measureText(str).width,
      k = Math.min((w * (o.w || 0.96)) / (tw * ax), (h * (o.h || 0.92)) / (72 * ay))
    g.setTransform(ax * k, 0, 0, ay * k, o.left ? 0 : (w - tw * ax * k) / 2, h / 2 + 36 * ay * k)
    g.fillText(str, 0, 0)
    const d = g.getImageData(0, 0, w, h).data
    for (let y = 0; y < f.rows; y++)
      for (let x = 0; x < f.cols; x++) {
        let v = 0
        for (let b = 0; b < Y; b++) for (let a = 0; a < X; a++) v += d[((y * Y + b) * w + x * X + a) * 4 + 3]
        v /= X * Y * 255
        m[y * f.cols + x] = v > 0.5 ? 2 : v > 0.14 ? 1 : 0
      }
    return m
  }
  /* where a dark section breaks up into the light one below it, or the other way round */
  AX.edge = (cv, words, o) => {
    const { hash, noise, ci } = AX,
      txt = words.toUpperCase(),
      n = txt.length
    let seed = (Math.random() * 90) | 0
    const E = o.last
      ? { l: atob('Rk9VTkRFRCBCWXxCUllBTlQgU0tBUkRBfE5BVEhBTiBDTEVWRU5HRVI=').split('|'), x: 0, y: 0, t: 0, k: 0, on: false }
      : null
    if (E) {
      let hold = 0
      const at = (e) => {
        const r = cv.getBoundingClientRect()
        return [(e.clientX - r.left) / f.cw, (e.clientY - r.top) / f.ch]
      }
      addEventListener(
        'pointerdown',
        (e) => {
          if (e.pointerType === 'mouse' || !f.on) return
          const [x, y] = at(e)
          if (y < 0 || y > f.rows) return
          hold = 1
          f.mx = x
          f.my = y
          f.over = true
        },
        { passive: true },
      )
      ;['pointerup', 'pointercancel'].forEach((n) =>
        addEventListener(n, () => {
          if (hold) {
            hold = 0
            f.over = false
            f.mx = f.my = -99
          }
        }),
      )
    }
    const f = new AX.Field(cv, {
      cw: () => (innerWidth < 760 ? 6.5 : 8),
      ch: () => (innerWidth < 760 ? 12 : 14),
      fps: 13,
      A: o.fill,
      B: o.knock || o.under,
      T: o.text,
      pre(f, t) {
        f.warm(4.5)
        if (!E) return
        const dt = Math.min(0.12, t - (E.p || t))
        E.p = t
        if (f.over && Math.hypot(f.mx - E.x, (f.my - E.y) * 1.8) < 5) E.t += dt
        else {
          E.t = 0
          E.x = f.mx
          E.y = f.my
        }
        E.k = Math.max(0, Math.min(1, E.k + (E.t > 0.8 ? dt * 1.1 : -dt * 1.2)))
        if (E.t > 0.8 && !E.on) {
          E.on = true
          E.r = Math.max(1, Math.min(f.rows - 4, Math.round(f.my) - 1))
          E.c = Math.max(10, Math.min(f.cols - 11, Math.round(f.mx)))
        }
        if (E.k === 0) E.on = false
      },
      fn(x, y, t, f, i) {
        const v0 = (y + 0.5) / f.rows,
          v = o.up ? 1 - v0 : v0,
          big = noise(x * 0.034 + seed, y * 0.16 + t * 0.05),
          mid = noise(x * 0.12 + 40, y * 0.8 - t * 0.09),
          k = (v - 0.52) * 2.5 + (big - 0.5) * 1.5 + (mid - 0.5) * 0.75
        let on = k > 0
        if (f.heat[i] > 0.22 && hash(x + ((t * 6) | 0), y) < 0.72) on = !on
        const near = Math.abs(k),
          w = noise(x * 0.3 + y * 7.3, y * 3.1 + Math.floor(t * 0.35 + hash(y, 3) * 7)),
          lone = hash(x * 3.1 + Math.floor(t * 0.25 + hash(x, y) * 9), y * 1.7)
        f.b = on ? 1 : 0
        if ((w > 0.36 + near * 0.52 && lone > 0.16) || (near > 0.5 && near < 1.25 && lone > 0.986)) {
          const c = txt[(x + y * 131 + Math.floor(hash(y, 1) * 900)) % n]
          f.c = ci(c === ' ' ? (lone > 0.6 ? '·' : ' ') : c)
          f.a = Math.max(3, Math.min(15, Math.round(15 - near * 12 - hash(x, y * 2) * 4)))
        }
        if (f.heat[i] > 0.22) f.a = 15
        if (E && E.on) {
          const s = E.l[y - E.r]
          if (s) {
            const q = x - E.c + (s.length >> 1),
              d = hash(x * 1.3, y * 2.7)
            if (q >= -1 && q <= s.length && d < E.k * 1.15) {
              f.b = v > 0.52 ? 1 : 0
              f.c = d > E.k * 1.15 - 0.16 && E.k < 1 ? 33 + ((hash(x, y + ((t * 9) | 0)) * 26) | 0) : ci(s[q] || ' ')
              f.a = 15
            }
          }
        }
      },
    })
    return f
  }
  /* one still plate per card. A shared atlas, drawn once, and animated only under the cursor */
  let sheet = null
  const PW = 6,
    PH = 10
  const sheetOf = (d) => {
    if (sheet && sheet.d === d) return sheet
    const W = Math.round(PW * d),
      H = Math.round(PH * d),
      c = document.createElement('canvas'),
      g = c.getContext('2d')
    c.width = W * GL.length
    c.height = H * 3
    g.font = `500 ${Math.round(7.8 * d)}px "Geist Mono",ui-monospace,monospace`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const hl = getComputedStyle(document.documentElement).getPropertyValue('--hl-dark').trim() || '#EFEEE9'
    ;['#EFEEE9', '#232323', hl].forEach((f, r) => {
      g.fillStyle = f
      GL.forEach((l, i) => g.fillText(l, (i + 0.5) * W, (r + 0.54) * H))
    })
    return (sheet = { d, W, H, c })
  }
  /* a phone thumbnail is too small for letters, so the same form is drawn as a dot matrix */
  AX.dots = (cv, shape) => {
    const d = Math.min(3, devicePixelRatio || 1),
      n = 31,
      w = cv.clientWidth
    if (!w) return null
    cv.width = cv.height = Math.round(w * d)
    const g = cv.getContext('2d'),
      p = cv.width / n,
      r = Math.max(1, Math.round(p * 0.72)),
      a = AX.art(shape, n, n, 1)
    g.fillStyle = '#EFEEE9'
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const v = a[y * n + x]
        if (!v) continue
        g.globalAlpha = 0.16 + (0.84 * v) / 15
        g.fillRect(Math.round(x * p), Math.round(y * p), r, r)
      }
    return { to() {} }
  }
  AX.plate = (cv, shape, json) => {
    const d = Math.min(2, devicePixelRatio || 1),
      w = cv.clientWidth,
      h = cv.clientHeight,
      s = sheetOf(d)
    if (!w || !h) return null
    cv.width = Math.round(w * d)
    cv.height = Math.round(h * d)
    const cols = Math.floor(cv.width / s.W),
      rows = Math.floor(cv.height / s.H),
      ox = Math.round((cv.width - cols * s.W) / 2),
      oy = Math.round((cv.height - rows * s.H) / 2),
      g = cv.getContext('2d'),
      art = AX.art(shape, cols, rows, PW / PH),
      text = json.replace(/[{}"]/g, '') + ' ',
      lines = [],
      kind = []
    {
      const k = JSON.parse(json),
        L = []
      for (const [a, b] of Object.entries(k)) {
        let l = a + ': ',
          v = a.length + 2
        for (const word of String(b).split(' ')) {
          if (l.length + word.length > cols - 3) {
            L.push([l, v])
            l = '  '
            v = 0
          }
          l += word + ' '
        }
        L.push([l, v])
      }
      const top = Math.max(1, (rows - L.length) >> 1)
      L.slice(0, rows - 1).forEach((l, i) => {
        lines[top + i] = l[0]
        kind[top + i] = l[1]
      })
    }
    const draw = (p) => {
      g.clearRect(0, 0, cv.width, cv.height)
      const edge = p * (cols + 6) - 3
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const j = AX.hash(x, y) * 5 - 2.5,
            X = ox + x * s.W,
            Y = oy + y * s.H
          if (x + j < edge) {
            if (x + j > edge - 1.6 && p < 1) {
              g.globalAlpha = 1
              g.fillStyle = '#EFEEE9'
              g.fillRect(X, Y, s.W, s.H)
              continue
            }
            const l = lines[y],
              c = l && l[x - 2]
            if (c && c !== ' ') {
              g.globalAlpha = x - 2 >= kind[y] ? 1 : 0.55
              g.drawImage(s.c, AX.ci(c) * s.W, x - 2 >= kind[y] ? s.H * 2 : 0, s.W, s.H, X, Y, s.W, s.H)
            }
          } else {
            const a = art[y * cols + x]
            if (a) {
              const c = text[(x + y * 29) % text.length]
              g.globalAlpha = a / 15
              g.drawImage(s.c, AX.ci(c === ' ' ? '·' : c) * s.W, 0, s.W, s.H, X, Y, s.W, s.H)
            }
          }
        }
      g.globalAlpha = 1
    }
    draw(0)
    let p = 0,
      to = 0,
      run = 0,
      last = 0
    const step = (t) => {
      const k = Math.min(0.05, (t - last) / 1000)
      last = t
      p = to > p ? Math.min(to, p + k * 2.6) : Math.max(to, p - k * 3.4)
      draw(p)
      run = p !== to ? requestAnimationFrame(step) : 0
    }
    return {
      to(v) {
        to = v
        if (AX.reduced) {
          p = v
          return draw(p)
        }
        if (!run) {
          last = performance.now()
          run = requestAnimationFrame(step)
        }
      },
    }
  }
}
