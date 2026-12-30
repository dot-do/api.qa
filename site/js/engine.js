/* engine.js: one letter made of text, with rings of words around it. Two instanced meshes of characters, one atlas, no models and no images.
   `body` fills the letter in, so it reads at a glance. `AX.gl.tint` colors it. This is its own file: the page fetches it when the grade
   section comes near, so nobody waits for three.js. */
import * as T from 'three'
{
  const AX = window.AX,
    TAU = Math.PI * 2
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
    mix = (a, b, t) => a + (b - a) * t
  const small = () => document.documentElement.clientWidth < 760
  const BONE = [0.937, 0.933, 0.914],
    COAL = [0.137, 0.137, 0.137],
    HL = (
      getComputedStyle(document.documentElement)
        .getPropertyValue('--hl-dark')
        .trim()
        .match(/[\da-f]{2}/gi) || ['ef', 'ee', 'e9']
    ).map((h) => parseInt(h, 16) / 255)

  /* ---------- forms: stacks of horizontal slices, each slice a closed outline ---------- */
  const S = {}
  /* a letter, cut from a block. Each slice is the strokes at that height */
  const word = (s, rows, deep = 0.13) => ({
    say: s,
    yaw: -0.34,
    turn: 0.2,
    k: small() ? 1 : 0.82,
    get p() {
      if (this._p) return this._p
      const c = document.createElement('canvas'),
        g = c.getContext('2d', { willReadFrequently: true }),
        R = rows || s.match(/.2?/g),
        F = '700 200px Geist,Arial,sans-serif',
        cap = 142,
        lead = 166,
        st = R.length > 2 ? 92 : 128
      g.font = F
      const w = Math.ceil(Math.max(...R.map((r, i) => i * st + g.measureText(r).width))) + 8,
        H = cap + lead * (R.length - 1) + 8
      c.width = w
      c.height = H
      g.font = F
      R.forEach((r, i) => g.fillText(r, i * st, 4 + cap + i * lead))
      const d = g.getImageData(0, 0, w, H).data,
        on = (x, y) => d[(y * w + x) * 4 + 3] > 120,
        u = Math.min(2 / w, 1.94 / H),
        h = (H * u) / 2
      return (this._p = [
        {
          y0: -h,
          y1: h,
          f: (t) => {
            const y = Math.min(H - 1, Math.round((1 - t) * (H - 1))),
              o = []
            let a = -1
            for (let x = 0; x <= w; x++) {
              const v = x < w && on(x, y)
              if (v && a < 0) a = x
              if (!v && a >= 0) {
                if (x - a > 3) o.push({ x: ((a + x) / 2 - w / 2) * u, z: 0, w: ((x - a) / 2) * u, d: deep, n: 14 })
                a = -1
              }
            }
            return o
          },
        },
      ])
    },
  })
  for (const s of ['A+', 'A', 'B', 'C', 'D', 'F', '?'])
    S[s] = Object.assign(Object.create(word(s, [s], 0.19)), { yaw: -0.42, turn: 0.3, k: s.length > 1 ? 1 : 0.8 })

  /* walk each outline at an even step, so text wraps the form line by line */
  const cache = {}
  function build(name, N, aspect) {
    const key = name + N
    if (cache[key]) return cache[key]
    const def = S[name],
      M = 96,
      ox = new Float32Array(M + 1),
      oz = new Float32Array(M + 1),
      ol = new Float32Array(M + 1)
    let lh = 0.05,
      out
    for (let pass = 0; pass < 4; pass++) {
      const cw = lh * aspect
      out = new Float32Array(N * 6)
      let n = 0,
        total = 0
      for (const part of def.p) {
        const H = part.y1 - part.y0,
          rows = Math.max(1, Math.round(H / lh))
        for (let r = rows - 1; r >= 0; r--) {
          const t = (r + 0.5) / rows,
            y = part.y0 + H * t,
            a = part.f(t),
            b = part.f(Math.min(0.999, t + 0.02))
          a.forEach((c, ci) => {
            const ny = clamp(b[ci] ? (c.w - b[ci].w) / (0.02 * H + 1e-4) : 0, -3, 3),
              e = 2 / c.n
            ol[0] = 0
            for (let i = 0; i <= M; i++) {
              const q = (-TAU * i) / M + Math.PI,
                C = Math.cos(q),
                s = Math.sin(q)
              ox[i] = c.x + c.w * Math.sign(C) * Math.abs(C) ** e
              oz[i] = c.z + c.d * Math.sign(s) * Math.abs(s) ** e
              if (i) ol[i] = ol[i - 1] + Math.hypot(ox[i] - ox[i - 1], oz[i] - oz[i - 1])
            }
            const per = ol[M],
              k = Math.floor(per / cw)
            if (k < 2) return
            const st = per / k
            let j = 1
            for (let i = 0; i < k; i++) {
              const L = (i + 0.5) * st
              while (j < M && ol[j] < L) j++
              const u = (L - ol[j - 1]) / (ol[j] - ol[j - 1] || 1),
                x = mix(ox[j - 1], ox[j], u),
                z = mix(oz[j - 1], oz[j], u)
              if (def.skip && def.skip(x, y, z)) continue
              total++
              if (n < N) {
                out.set([x, y, z, Math.atan2(oz[j] - oz[j - 1], ox[j] - ox[j - 1]), ny, 1], n * 6)
                n++
              }
            }
          })
        }
      }
      if (pass < 3) lh *= Math.sqrt(total / (N * 0.985))
    }
    const K = Object.keys(cache)
    if (K.length > 70) for (const k of K.slice(0, 20)) delete cache[k]
    return (cache[key] = { d: out, lh, yaw: def.yaw })
  }
  /* the same outlines as a solid, a hair smaller, so near text hides far text */
  const solids = {}
  function solid(name) {
    if (solids[name] !== undefined) return solids[name]
    const v = [],
      ix = [],
      M = 36,
      IN = 0.018
    for (const part of S[name].p) {
      const H = part.y1 - part.y0,
        rows = Math.max(1, Math.min(34, Math.round(H / 0.045)))
      for (let r = 0; r < rows; r++) {
        const y0 = part.y0 + IN * 0.5 + ((H - IN) * r) / rows,
          y1 = part.y0 + IN * 0.5 + ((H - IN) * (r + 1)) / rows
        for (const c of part.f((r + 0.5) / rows)) {
          const w = c.w - IN,
            d = c.d - IN
          if (w <= 0.002 || d <= 0.002) continue
          const e = 2 / c.n,
            o = v.length / 3
          v.push(c.x, y0, c.z, c.x, y1, c.z)
          for (let i = 0; i <= M; i++) {
            const q = (TAU * i) / M,
              C = Math.cos(q),
              s = Math.sin(q),
              x = c.x + w * Math.sign(C) * Math.abs(C) ** e,
              z = c.z + d * Math.sign(s) * Math.abs(s) ** e
            v.push(x, y0, z, x, y1, z)
            if (i) {
              const k = o + 2 + i * 2
              ix.push(k - 2, k, k - 1, k, k + 1, k - 1, o, k, k - 2, o + 1, k - 1, k + 1)
            }
          }
        }
      }
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3))
    g.setIndex(ix)
    return (solids[name] = g)
  }

  const cv = document.getElementById('gl')
  let gl = null
  try {
    gl = new T.WebGLRenderer({ canvas: cv, alpha: true, antialias: false, powerPreference: 'high-performance' })
  } catch (e) {
    gl = null
  }
  if (!gl) document.documentElement.classList.add('no-gl')
  else {
    gl.setClearColor(0, 0)
    gl.autoClear = false
    const FOV = 34,
      cam = new T.PerspectiveCamera(FOV, 1, 10, 20000)

    /* ---------- one atlas: Geist Mono ---------- */
    const COLS = 16,
      ROWS = 7,
      CW = 72,
      CHH = 128,
      EXTRA = '·—…→*°',
      ADV = 0.6
    const idx = (c) => {
      const k = c.charCodeAt(0)
      if (k >= 32 && k < 127) return k - 32
      const e = EXTRA.indexOf(c)
      return e < 0 ? 0 : 95 + e
    }
    const ac = document.createElement('canvas')
    ac.width = COLS * CW
    ac.height = ROWS * CHH
    const atlas = new T.CanvasTexture(ac)
    atlas.generateMipmaps = true
    atlas.minFilter = T.LinearMipmapLinearFilter
    atlas.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
    function drawAtlas() {
      const g = ac.getContext('2d')
      g.clearRect(0, 0, ac.width, ac.height)
      g.fillStyle = '#fff'
      g.textAlign = 'center'
      g.textBaseline = 'alphabetic'
      g.font = '500 96px "Geist Mono",ui-monospace,monospace'
      const fm = g.measureText('M'),
        base = 64 + ((fm.fontBoundingBoxAscent || 90) - (fm.fontBoundingBoxDescent || 26)) / 2
      for (let i = 0; i < 95 + EXTRA.length; i++)
        g.fillText(i < 95 ? String.fromCharCode(32 + i) : EXTRA[i - 95], ((i % COLS) + 0.5) * CW, Math.floor(i / COLS) * CHH + base)
      atlas.needsUpdate = true
    }
    drawAtlas()
    const FRAG = `uniform sampler2D uTex; uniform vec3 uCol,uBg,uHl; varying vec2 vUv; varying float vA; varying float vInv; varying float vH;
void main(){ float t = texture2D(uTex,vUv,-.7).a; t = smoothstep(.1,.68,t); if(vInv>.5) gl_FragColor = vec4(mix(uCol,uBg,t),vA); else gl_FragColor = vec4(mix(uCol,uHl,vH),t*vA); }`
    const UV = `vec2 cell = vec2(mod(ch,16.),floor(ch/16.)); vUv = vec2((cell.x+position.x+.5)/16., 1.-(cell.y+.5-position.y)/7.);`
    const quad = (n) => {
      const g = new T.InstancedBufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3))
      g.setIndex([0, 1, 2, 0, 2, 3])
      g.instanceCount = n
      return g
    }
    const v3 = (a) => ({ value: new T.Vector3(...a) })
    const tone = (f) => (f.tint ? [f.tint, COAL] : [BONE, COAL]),
      hex = (h) => h.match(/[\da-f]{2}/gi).map((x) => parseInt(x, 16) / 255)

    /* ---------- a form made of text ---------- */
    const VERT = `
attribute vec4 aA,aB,aM,aS,aR; attribute vec3 aC,aP; attribute vec2 aF;
uniform mat3 uRot; uniform float uMorph,uScale,uGA,uGB,uScan,uFont,uShow,uPage,uPF,uCz; uniform vec2 uPos; uniform vec4 uSlot,uSlotB; uniform vec3 uPtr;
varying vec2 vUv; varying float vA; varying float vInv; varying float vH;
float ez(float t){ t=clamp(t,0.,1.); return t<.5?4.*t*t*t:1.-pow(-2.*t+2.,3.)*.5; }
void main(){
  float m = ez(uMorph*1.7-aR.x*.7), h = step(.5,m), hump = sin(m*3.14159);
  vec3 dir = normalize(aR.yzw-.5); vec3 o = mix(aA.xyz,aB.xyz,m)+dir*hump*.42;
  float on = mix(aM.y,aM.w,m), ny = mix(aM.x,aM.z,h), ang = mix(aA.w,aB.w,h);
  vec3 tn = uRot*vec3(cos(ang),0.,sin(ang)), up = uRot*vec3(0.,1.,0.), nor = normalize(cross(tn,up)+up*ny*.8);
  float fly = ez((1.-uShow)*1.5-aR.w*.5);
  vec3 p = uRot*o*uScale+dir*fly*uScale*vec3(2.2,1.6,1.6);
  float d = distance(p.xy+uPos,uPtr.xy), near = uPtr.z*smoothstep(uScale*.32,0.,d)*step(0.,nor.z)*(1.-step(.5,(uScan+uScale)/(uScale*4.)));
  p += nor*near*uScale*.16; vInv = step(.45,near)*step(aR.y,.55);
  vec4 sl = mix(uSlot,uSlotB,h); vec2 sxy = mix(aS.xy,aS.zw,h); vec2 q = vec2(sl.x+sxy.x*sl.z,sl.y-sxy.y*sl.w);
  float r = ez((uScan-q.x)/(uScale*.5)+aR.z*.5-.25)*(1.-hump), ff = mix(aF.x,aF.y,h), first = min(1.,ff);
  float zf = uScale*.9, kz = 1.-zf/uCz; p = mix(p,vec3((q+uPos)*kz-uPos,zf),r); p.z += sin(r*3.14159)*uScale*.4;
  vInv = max(vInv,step(.02,r)*step(r,.92)*step(aR.y,.4)); vH = step(1.5,ff)*smoothstep(.55,1.,r)*step(uPage,0.);
  vec3 X = normalize(mix(tn,vec3(1.,0.,0.),r)), Y = normalize(mix(up,vec3(0.,1.,0.),r));
  float g = mix(mix(uGA,uGB,m)*uScale,uFont*1.3333*kz,r)*mix(1.,1.2,near);
  float light = clamp(dot(nor,normalize(vec3(-.5,.75,.62))),0.,1.), rim = pow(1.-abs(nor.z),3.)*.35;
  float a = mix(.05,1.,smoothstep(-.2,.45,nor.z))*(.4+.95*light*light+rim); a = mix(a,first,r)*on*(1.-fly);
  vec3 w = p+vec3(uPos,0.); float pg = ez(uPage*1.6-aR.x*.6);
  if(uPage>0.){ /* a letter with no place on the page fades where it is */ w = mix(w,vec3(aP.xy,0.),pg*aP.z); w.z += aP.z* sin(pg*3.14159)*200.*(aR.y-.2); X = normalize(mix(X,vec3(1.,0.,0.),pg)); Y = normalize(mix(Y,vec3(0.,1.,0.),pg)); g = mix(g,uPF*1.3333,pg); a = mix(a*(1.-smoothstep(0.,.4,uPage)),mix(a,1.,pg),aP.z); vInv = step(.05,pg)*step(pg,.88)*step(aR.z,.22)*aP.z; }
  float ch = mix(mix(aC.x,aC.y,h),aC.z,step(.5,pg)*step(.0001,uPage)); ${UV}
  vA = min(1.,a); if(vInv>.5) vA = max(vA,.96)*step(.02,a);
  vec3 wp = w+X*position.x*g*.5625+Y*position.y*g; if(vA<.012) wp = vec3(1e6); gl_Position = projectionMatrix*viewMatrix*vec4(wp,1.);
}`
    const pretty = (r, cols) => {
      const o = [],
        w = (k, v, end) => {
          const lead = '  "' + k + '": "',
            full = lead + v + '"' + end
          if (full.length <= cols) return o.push(full)
          let l = lead
          for (const word of (v + '"' + end).split(' ')) {
            if ((l + word).length > cols && l !== lead) {
              o.push(l.trimEnd())
              l = '    '
            }
            l += word + ' '
          }
          o.push(l.trimEnd())
        }
      o.push('{')
      const K = Object.keys(r)
      K.forEach((k, i) => w(k, String(r[k]), i < K.length - 1 ? ',' : ''))
      o.push('}')
      return o
    }
    const ease = (m, r) => {
      const t = clamp(m * 1.7 - r * 0.7, 0, 1)
      return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
    }
    const E3 = new T.Euler(),
      M4 = new T.Matrix4()
    const UCZ = { value: 1000 }
    class Form {
      constructor(key, N, o) {
        Object.assign(this, {
          key,
          N,
          o,
          el: document.getElementById('stage-' + key) || document.querySelector('.stage'),
          scan: 0,
          scanT: 0,
          view: 0,
          yaw: 0,
          yawT: 0,
          tx: 0,
          ty: 0,
          clip: null,
          cur: null,
          dim: 1,
        })
        this.clip = this.el.closest('[data-clip]') || this.el
        this.scene = new T.Scene()
        this.geo = quad(N)
        this.A = {}
        for (const [n, s] of [
          ['aA', 4],
          ['aB', 4],
          ['aM', 4],
          ['aC', 3],
          ['aS', 4],
          ['aP', 3],
          ['aR', 4],
          ['aF', 2],
        ]) {
          const a = new T.InstancedBufferAttribute(new Float32Array(N * s), s)
          a.setUsage(T.DynamicDrawUsage)
          this.geo.setAttribute(n, a)
          this.A[n] = a.array
        }
        for (let i = 0; i < N * 4; i++) this.A.aR[i] = Math.random()
        const U = (this.U = {
          uTex: { value: atlas },
          uCol: v3(tone(this)[0]),
          uBg: v3(tone(this)[1]),
          uHl: v3(HL),
          uMorph: { value: 1 },
          uRot: { value: new T.Matrix3() },
          uScale: { value: 1 },
          uPos: { value: new T.Vector2() },
          uGA: { value: 0 },
          uGB: { value: 0 },
          uScan: { value: -1e4 },
          uSlot: { value: new T.Vector4() },
          uSlotB: { value: new T.Vector4() },
          uFont: { value: 15 },
          uShow: { value: 0 },
          uPtr: { value: new T.Vector3(-1e4, -1e4, 0) },
          uPage: { value: 0 },
          uPF: { value: 15 },
          uCz: UCZ,
        })
        this.mesh = new T.Mesh(
          this.geo,
          new T.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, vertexShader: VERT, fragmentShader: FRAG }),
        )
        this.mesh.frustumCulled = false
        this.mesh.renderOrder = 2
        this.scene.add(this.mesh)
        this.uOcc = { value: 0 }
        this.block = new T.Mesh(
          new T.BufferGeometry(),
          new T.ShaderMaterial({
            side: T.DoubleSide,
            colorWrite: !!o.body,
            uniforms: {
              uCol: U.uCol,
              uBody: { value: o.body || 0 },
              uRot: U.uRot,
              uScale: U.uScale,
              uPos: U.uPos,
              uScan: U.uScan,
              uOcc: this.uOcc,
            },
            vertexShader:
              'uniform mat3 uRot; uniform float uScale; uniform vec2 uPos; varying float vX; varying vec3 vP; void main(){ vec3 p = uRot*position*uScale; vX = p.x; vP = p; gl_Position = projectionMatrix*viewMatrix*vec4(p+vec3(uPos,0.),1.); }',
            fragmentShader:
              'uniform float uScan,uScale,uOcc,uBody; uniform vec3 uCol; varying float vX; varying vec3 vP; float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); } void main(){ if(vX < uScan+uScale*.32 || h(floor(gl_FragCoord.xy)) > uOcc) discard; vec3 n = normalize(cross(dFdx(vP),dFdy(vP))); if(n.z < 0.) n = -n; float l = clamp(dot(n,normalize(vec3(-.5,.75,.62))),0.,1.); gl_FragColor = vec4(uCol*uBody*(.3+.95*l),1.); }',
          }),
        )
        this.block.frustumCulled = false
        this.scene.add(this.block)
      }
      show(rec, name) {
        const R = this.el.getBoundingClientRect(),
          cols = clamp(Math.floor((R.width * 0.94) / (15 * ADV)), 26, 46),
          lines = Array.isArray(rec) ? rec : pretty(rec, cols),
          { A, U, N } = this,
          b = build(name, N, 0.62),
          m = U.uMorph.value
        for (let i = 0; i < N; i++) {
          const e = ease(m, A.aR[i * 4]),
            h = e >= 0.5,
            a = i * 4
          for (let k = 0; k < 3; k++) A.aA[a + k] = mix(A.aA[a + k], A.aB[a + k], e)
          A.aM[a + 1] = mix(A.aM[a + 1], A.aM[a + 3], e)
          if (h) {
            A.aA[a + 3] = A.aB[a + 3]
            A.aM[a] = A.aM[a + 2]
            A.aC[i * 3] = A.aC[i * 3 + 1]
            A.aS[a] = A.aS[a + 2]
            A.aS[a + 1] = A.aS[a + 3]
            A.aF[i * 2] = A.aF[i * 2 + 1]
          }
        }
        U.uGA.value = mix(U.uGA.value, U.uGB.value, clamp(m, 0, 1))
        if (m > 0.5) U.uSlot.value.copy(U.uSlotB.value)
        const chars = [],
          plain = !lines[0].startsWith('{')
        lines.forEach((l, r) => {
          const lead = l.length - l.trimStart().length,
            m = /^\s*"[^"]+": /.exec(l),
            v0 = plain ? 1e3 : m ? m[0].length : /^[{}]/.test(l) ? 1e3 : 0,
            end = l.replace(/,$/, '').length
          if (r) chars.push([0, 0, r, 1])
          for (let c = lead; c < l.length; c++)
            chars.push([idx(l[c]), c, r, plain ? 1 : c >= end ? 0.5 : c >= v0 ? 2 : '{}:'.includes(l[c]) ? 0.5 : 1])
        })
        const L = chars.length || 1
        for (let i = 0; i < N; i++) {
          const o = i * 6,
            a = i * 4,
            on = b.d[o + 5],
            c = chars[i % L]
          if (on) for (let k = 0; k < 4; k++) A.aB[a + k] = b.d[o + k]
          A.aM[a + 2] = b.d[o + 4]
          A.aM[a + 3] = on
          A.aC[i * 3 + 1] = c[0]
          A.aS[a + 2] = c[1]
          A.aS[a + 3] = c[2]
          A.aF[i * 2 + 1] = i < L ? c[3] : 0
        }
        U.uGB.value = b.lh * 1.16
        for (const k of ['aA', 'aB', 'aM', 'aC', 'aS', 'aF']) this.geo.attributes[k].needsUpdate = true
        const first = !this.cur
        if (first) U.uGA.value = U.uGB.value
        U.uMorph.value = AX.reduced || first ? 1 : 0
        this.yawT = b.yaw
        if (first) this.yaw = b.yaw
        this.uOcc.value = 0
        this.block.geometry = solid(name)
        this.cur = { name, w: Math.max(...lines.map((l) => l.length)), h: lines.length }
        wake()
      }
      /* returns false when off screen */
      tick(t, dt, k) {
        const { U, o } = this,
          R = this.el.getBoundingClientRect()
        this.R = R
        const live = R.width && R.bottom > -40 && R.top < H + 40 && this.cur
        if (!live) {
          if (!page && !pageT) this.view = 0
          return false
        }
        this.view += (1 - this.view) * (AX.reduced ? 1 : 1 - Math.exp(-dt * 1.9))
        U.uShow.value = this.view > 0.995 ? 1 : this.view
        const x = R.left + R.width / 2 - W / 2,
          y = H / 2 - R.top - R.height / 2,
          sc = Math.min(R.width, R.height * 1.15) * o.fit * (S[this.cur.name].k || 1)
        this.x = x
        this.y = y + sc * (o.lift || 0)
        this.sc = sc
        U.uPos.value.set(this.x, this.y)
        U.uScale.value = sc
        const c = this.cur,
          f = Math.min(o.font || 15, (R.width * 0.94) / (c.w * ADV)),
          cw = f * ADV,
          lh = f * 1.65
        U.uFont.value = f
        U.uSlotB.value.set((-c.w * cw) / 2 + cw / 2, (c.h * lh) / 2 - lh / 2, cw, lh)
        const hw = (c.w * cw) / 2
        this.scan += (this.scanT - this.scan) * (AX.reduced ? 1 : 1 - Math.exp(-dt * 4.2))
        U.uScan.value = mix(-Math.max(hw, sc) - sc * 0.6, hw + sc * 0.8, this.scan)
        if (this.tint && !page && !pageT) {
          /* the color turns while the letters are in the air */ const e = clamp((U.uMorph.value - 0.3) / 0.3, 0, 1),
            j = clamp(this.scan * 2 - 0.6, 0, 1)
          U.uCol.value.set(...[0, 1, 2].map((i) => mix(mix(this.tint0[i], this.tint[i], e), BONE[i], j)))
        }
        this.yaw += (this.yawT - this.yaw) * k * 0.6
        const px = (ptr.x - this.x) / W,
          py = (ptr.y - this.y) / H
        this.tx += ((ptr.v > 0.1 ? clamp(py, -1, 1) * 0.4 : 0) - this.tx) * k * 0.5
        this.ty += ((ptr.v > 0.1 ? clamp(px, -1, 1) * 0.9 : 0) - this.ty) * k * 0.5
        const spin = AX.reduced ? 0 : c.name === 'world' ? t * 0.16 : Math.sin(t * 0.42) * (S[c.name].turn || 0.34)
        this.roll = (this.roll || 0) + ((S[c.name].roll || 0) - (this.roll || 0)) * k * 0.6
        E3.set((o.pitch || 0.22) - this.tx, this.yaw + spin + this.ty, this.roll, 'XYZ')
        U.uRot.value.setFromMatrix4(M4.makeRotationFromEuler(E3))
        if (U.uMorph.value < 1) {
          U.uMorph.value = Math.min(1, U.uMorph.value + dt / 1.5)
          if (U.uMorph.value === 1) U.uSlot.value.copy(U.uSlotB.value)
        } else U.uSlot.value.copy(U.uSlotB.value)
        this.uOcc.value = clamp(this.uOcc.value + (U.uMorph.value === 1 && this.view > 0.9 ? dt * 3 : -dt * 8), 0, 1)
        this.block.visible = this.uOcc.value > 0 && !page
        U.uPtr.value.set(ptr.x, ptr.y, ptr.v * (o.touch === false ? 0 : 1))
        return true
      }
    }

    /* ---------- the rings ---------- */
    const RV = `
attribute vec4 aK; /* radius, angle, char, seed */ attribute vec3 aL; /* listing, ring, dot */
uniform mat3 uDisc; uniform vec2 uPos; uniform vec3 uBand; uniform vec3 uPtr; uniform float uS,uT,uHot,uDim,uIn,uG,uSpin,uLit;
varying vec2 vUv; varying float vA; varying float vInv; varying float vH;
float h1(float n){ return fract(sin(n)*43758.5453); }
void main(){
  vH = 0.; float dir = mod(aL.y,2.)<.5?1.:-1.; float th = aK.y+dir*uSpin*(1.6-aL.y*.07);
  float inn = clamp(uIn*2.4-aL.y*.1-aK.w*.3,0.,1.); inn = 1.-pow(1.-inn,3.);
  float r = aK.x*uS*mix(1.5,1.,inn); vec2 l = vec2(cos(th),sin(th))*r;
  float d = distance(l,uPtr.xy), near = uPtr.z*smoothstep(uS*.62,0.,d);
  float z = near*uS*.34+sin(aK.x*7.-uT*1.3)*uS*.02+(1.-inn)*uS*(aK.w-.5)*3.;
  vec3 X = uDisc*vec3(-sin(th),cos(th),0.), Y = uDisc*vec3(-cos(th),-sin(th),0.), N = uDisc[2];
  vec3 w = uDisc*vec3(l,0.)+N*z+vec3(uPos,0.);
  float hot = step(abs(aL.x-uHot),.1)*(1.-aL.z);
  float tick = floor(uT*.55+aK.w*13.), gone = step(h1(tick*1.7+aK.w*91.),.13)*(1.-hot)*(1.-step(.2,near));
  float depth = smoothstep(-1.,.75,-sin(th)); 
  float a = mix(.26,1.,smoothstep(0.,.8,depth))*uDim; a = mix(a,1.,max(hot,near)); a *= mix(1.,.8,aL.z)*(1.-gone)*inn; if(uLit>=0.) a *= mix(aL.x<-.5?.6:mix(.3,1.25,step(aL.x,uLit-.5)),1.,max(hot,near)); float sy = w.y*uBand.z/max(1.,uBand.z-w.z); a *= smoothstep(uBand.x,uBand.x+54.,sy)*(1.-smoothstep(uBand.y-34.,uBand.y,sy));
  vInv = max(hot,step(.62,near)*step(aK.w,.5)*(1.-aL.z)); vA = a; float ch = aK.z; ${UV}
  float g = uG*uS*mix(1.,1.12,near)*mix(1.,.5,aL.z); vec3 wp = w+X*position.x*g*.5625+Y*position.y*g; if(a<.012) wp = vec3(1e6);
  gl_Position = projectionMatrix*viewMatrix*vec4(wp,1.);
}`
    class Rings {
      constructor(form, list, cats) {
        if (form.rings) {
          form.scene.remove(form.rings.mesh)
          form.rings.mesh.geometry.dispose()
          form.rings.mesh.material.dispose()
        }
        form.rings = this
        this.f = form
        const O = form.o.ring || {}
        this.gap = O.gap || 0.235
        this.r0 = O.r0 || 1.28
        this.g = O.g || 0.125
        this.drop = O.drop === undefined ? 0.5 : O.drop
        const step = this.g * 0.64,
          K = [],
          L = []
        this.rows = []
        this.n = O.n || (small() ? 6 : 17)
        for (let i = 0; i < this.n; i++) {
          const c = cats[i % cats.length],
            set = list.map((l, n) => [l, n]).filter((x) => x[0].category === c),
            r = this.r0 + i * this.gap,
            cap = Math.floor((TAU * r) / step),
            row = new Int16Array(cap).fill(-1)
          let p = 0,
            q = i * 3
          const txt = []
          while (p < cap) {
            const [l, n] = set[q++ % set.length],
              s = l.name
                .split(/ [—(]|\/ /)[0]
                .trim()
                .toUpperCase(),
              gap = 3 + ((q * 7 + i * 5) % 11)
            if (p + s.length + gap > cap) {
              while (p < cap) {
                txt.push(['·', -1])
                p++
              }
              break
            }
            for (const ch of s) {
              txt.push([ch, n])
              row[p++] = n
            }
            for (let k = 0; k < gap; k++) {
              txt.push([k % 2 ? '·' : ' ', -1])
              p++
            }
          }
          txt.forEach(([ch, n], j) => {
            if (ch === ' ') return
            K.push(r, (j / cap) * TAU, idx(ch), Math.random())
            L.push(n, i, ch === '·' ? 1 : 0)
          })
          this.rows.push({ r, cap, row })
          const r2 = r + this.gap / 2,
            dots = Math.floor((TAU * r2) / 0.12)
          for (let j = 0; j < dots; j++) {
            K.push(r2, (j / dots) * TAU, idx('·'), Math.random())
            L.push(-1, i, 1)
          }
        }
        const n = K.length / 4,
          g = quad(n)
        g.setAttribute('aK', new T.InstancedBufferAttribute(new Float32Array(K), 4))
        g.setAttribute('aL', new T.InstancedBufferAttribute(new Float32Array(L), 3))
        this.U = {
          uTex: { value: atlas },
          uLit: { value: O.lit === undefined ? -1 : O.lit },
          uCol: v3(BONE),
          uBg: v3(COAL),
          uDisc: { value: new T.Matrix3() },
          uPos: { value: new T.Vector2() },
          uBand: { value: new T.Vector3(-1e6, 1e6, 1e3) },
          uPtr: { value: new T.Vector3(1e5, 1e5, 0) },
          uS: { value: 1 },
          uT: { value: 0 },
          uHot: { value: -9 },
          uDim: { value: 1 },
          uIn: { value: 0 },
          uG: { value: this.g * 1.3333 },
          uSpin: { value: 0 },
        }
        this.mesh = new T.Mesh(
          g,
          new T.ShaderMaterial({ uniforms: this.U, transparent: true, depthWrite: false, vertexShader: RV, fragmentShader: FRAG }),
        )
        this.mesh.frustumCulled = false
        this.mesh.renderOrder = 1
        form.scene.add(this.mesh)
        this.count = n
        this.B = [new T.Vector3(), new T.Vector3(), new T.Vector3()]
        this.over = -1
        this.roll = 0
      }
      tick(t, dt, k) {
        const { U, f } = this,
          prog = clamp(-f.R.top / Math.max(1, f.R.height), 0, 1),
          tilt = mix(1.13, 0.52, prog * prog * (3 - 2 * prog)) - (ptr.v > 0.05 ? clamp(ptr.y / H, -1, 1) * 0.1 : 0)
        this.tilt = this.tilt === undefined ? tilt : this.tilt + (tilt - this.tilt) * k
        this.roll += ((ptr.v > 0.05 ? (ptr.x / W) * 0.16 : 0) - 0.1 - this.roll) * k * 0.5
        E3.set(-this.tilt, 0, this.roll, 'ZXY')
        M4.makeRotationFromEuler(E3)
        U.uDisc.value.setFromMatrix4(M4)
        M4.extractBasis(...this.B)
        const s = f.sc * (1 + prog * 0.5),
          cy = f.y - f.sc * this.drop
        U.uS.value = s
        U.uPos.value.set(f.x, cy)
        /* on a phone the rings fade out where the picture ends, so they never run under the words */ document.documentElement
          .clientWidth <= 600
          ? U.uBand.value.set(H / 2 - f.R.bottom - 6, H / 2 - f.R.top + 22, cam.position.z)
          : U.uBand.value.set(-1e6, 1e6, 1e3)
        U.uT.value = t
        U.uIn.value = AX.reduced ? 1 : Math.min(1, U.uIn.value + dt * 0.45)
        U.uSpin.value += AX.reduced ? 0 : dt * 0.035
        U.uDim.value += (mix(1, 0.16, clamp(f.scan * 1.6, 0, 1)) - U.uDim.value) * k
        /* where the cursor meets the disc */
        const n = this.B[2],
          cz = cam.position.z,
          D = new T.Vector3(ptr.x, ptr.y, -cz),
          q = n.dot(D),
          a = (n.x * f.x + n.y * cy - n.z * cz) / q
        this.over = -1
        if (ptr.v > 0.02 && a > 0) {
          const P = D.multiplyScalar(a).add(new T.Vector3(-f.x, -cy, cz)),
            lx = P.dot(this.B[0]),
            ly = P.dot(this.B[1])
          U.uPtr.value.set(lx, ly, ptr.v)
          const r = Math.hypot(lx, ly) / s,
            i = Math.round((r - this.r0) / this.gap),
            row = this.rows[i]
          if (row && Math.abs(r - row.r) < this.gap * 0.42 && ptr.v > 0.4) {
            const dir = i % 2 ? -1 : 1,
              th = Math.atan2(ly, lx) - dir * U.uSpin.value * (1.6 - i * 0.07),
              j = Math.floor(((((th / TAU) % 1) + 1) % 1) * row.cap + 0.5) % row.cap
            this.over = row.row[j]
          }
        } else U.uPtr.value.z = 0
        U.uHot.value = this.over >= 0 ? this.over : this.hold === undefined ? -9 : this.hold
      }
    }

    /* ---------- frame ---------- */
    let W = 0,
      H = 0,
      page = 0,
      pageT = 0,
      pageDone = null,
      last = 0,
      running = false,
      idle = 0
    const ptr = { x: -1e4, y: -1e4, on: 0, v: 0 }
    const forms = {}
    for (const k in AX.FORMS) if (document.getElementById('stage-' + k)) forms[k] = new Form(k, AX.FORMS[k].n[small() ? 1 : 0], AX.FORMS[k])
    let fly = Object.values(forms)[0]
    function size() {
      const w = document.documentElement.clientWidth,
        h = innerHeight
      H = w === W && matchMedia('(hover:none)').matches ? Math.max(H, h) : h
      if (w === W && cv.style.height === H + 'px') return
      W = w
      cv.style.height = H + 'px'
      gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
      gl.setSize(W, H, false)
      cam.aspect = W / H
      cam.position.z = H / 2 / Math.tan((FOV * Math.PI) / 360)
      UCZ.value = cam.position.z
      cam.updateProjectionMatrix()
    }
    size()
    addEventListener('resize', () => {
      size()
      wake()
    })
    function frame(now) {
      const dt = clamp((now - last) / 1000 || 0.016, 0, 0.05),
        t = now / 1000,
        k = 1 - Math.exp(-dt * 7)
      last = now
      cv.style.transform = `translate3d(0,${scrollY}px,0)`
      let live = false
      ptr.v += (ptr.on - ptr.v) * k
      if (page !== pageT) {
        page = pageT > page ? Math.min(pageT, page + dt / 1.15) : Math.max(pageT, page - dt / 0.95)
        if (page === pageT && pageDone) {
          const f = pageDone
          pageDone = null
          f()
        }
      }
      if (!AX.dry) {
        gl.setScissorTest(false)
        gl.clear()
        gl.setScissorTest(true)
      }
      for (const f of Object.values(forms)) {
        const main = f === fly,
          flying = main && (page > 0 || pageT > 0)
        let on = f.tick(t, dt, k)
        f.U.uPage.value = main ? page : 0
        if (f.rings) {
          if (on) f.rings.tick(t, dt, k)
          else f.rings.over = -1
          f.rings.mesh.visible = on && !(main && page >= 0.02)
        }
        if (flying) {
          on = true
          f.block.visible = false
          f.uOcc.value = 0 /* the body goes the moment its letters leave */
        }
        if (!on) continue
        live = true
        if (AX.dry) continue
        const C = flying ? { left: 0, top: 0, right: W, bottom: H } : f.clip.getBoundingClientRect(),
          x = Math.max(0, C.left),
          y = Math.max(0, H - C.bottom),
          w = Math.min(W, C.right) - x,
          h = H - Math.max(0, C.top) - y
        if (w <= 0 || h <= 0) continue
        gl.setScissor(x, y, w, h)
        gl.clearDepth()
        gl.render(f.scene, cam)
      }
      cv.style.visibility = live ? '' : 'hidden' /* Safari can keep showing the last frame after a clear */
      ;(AX.frames || []).forEach((fn) => fn(forms))
      if (AX.reduced) live = live && idle++ < 4
      running = live && !document.hidden && !AX.hold
      if (running) requestAnimationFrame(frame)
    }
    function wake() {
      idle = 0
      if (!running && !AX.hold) {
        running = true
        last = performance.now()
        requestAnimationFrame(frame)
      }
    }
    addEventListener('scroll', wake, { passive: true })
    document.addEventListener('visibilitychange', wake)
    addEventListener(
      'pointermove',
      (e) => {
        ptr.x = e.clientX - W / 2
        ptr.y = H / 2 - e.clientY
        ptr.on = e.pointerType === 'mouse' || e.buttons ? 1 : 0
        wake()
      },
      { passive: true },
    )
    document.documentElement.addEventListener('pointerleave', () => (ptr.on = 0))
    addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'mouse') ptr.on = 0
    })
    AX.gl = {
      forms,
      wake,
      lead(key) {
        fly = forms[key]
      },
      orbit(key, list, cats) {
        new Rings(forms[key], list, cats)
        wake()
      },
      bare(key) {
        const f = forms[key]
        if (f.rings) {
          f.scene.remove(f.rings.mesh)
          f.rings.mesh.geometry.dispose()
          f.rings.mesh.material.dispose()
          f.rings = null
        }
      },
      tint(key, h) {
        const f = forms[key]
        if (!f) return
        f.tint0 = f.tint || hex(h)
        f.tint = hex(h)
        if (AX.reduced || f.tint0 === f.tint) f.U.uCol.value.set(...f.tint)
        wake()
      },
      toPage(chars, font, done) {
        const f = fly,
          { A, N } = f
        A.aP.fill(0)
        const st = Math.max(1, N / Math.max(1, chars.length))
        chars.slice(0, N).forEach((c, i) => {
          const j = Math.floor(i * st) % N
          A.aP[j * 3] = c.x - W / 2
          A.aP[j * 3 + 1] = H / 2 - c.y
          A.aP[j * 3 + 2] = 1
          A.aC[j * 3 + 2] = idx(c.c)
        })
        f.geo.attributes.aP.needsUpdate = f.geo.attributes.aC.needsUpdate = true
        f.U.uPF.value = font
        {
          const p = AX.dark() ? [BONE, COAL] : [COAL, BONE]
          f.U.uCol.value.set(...p[0])
          f.U.uBg.value.set(...p[1])
        }
        if (AX.reduced) return done()
        pageT = 1
        pageDone = done
        wake()
      },
      fromPage(dark, done) {
        const f = fly
        if (dark) {
          f.U.uCol.value.set(...tone(f)[0])
          f.U.uBg.value.set(...tone(f)[1])
          f.view = 1
        } else {
          f.view = 0
          f.U.uShow.value = 0
        }
        if (AX.reduced) {
          page = pageT = 0
          this.home()
          done && done()
          wake()
          return
        }
        page = 1
        pageT = 0
        pageDone = () => {
          this.home()
          done && done()
        }
        wake()
      },
      home() {
        for (const f of Object.values(forms)) {
          f.U.uCol.value.set(...tone(f)[0])
          f.U.uBg.value.set(...tone(f)[1])
        }
        wake()
      },
      endPage() {
        page = pageT = 0
        fly.view = 0
        gl.setScissorTest(false)
        gl.clear()
        cv.style.visibility = 'hidden'
        wake()
      },
      step(n) {
        AX.hold = true
        AX.dry = true
        let t = last
        for (let i = 0; i < n; i++) frame((t += 33))
        AX.dry = false
        frame(t + 16)
      },
      debug: () => ({ page, tris: gl.info.render.triangles }),
    }
    document.fonts &&
      document.fonts
        .load('500 96px "Geist Mono"')
        .then(() => {
          drawAtlas()
          wake()
        })
        .catch(() => {})
  }
}
