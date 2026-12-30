/* field.js: the color behind a grade. A sheet of character cells, set in the words of the report, that rises like weather
   and takes the color of whatever grade is in front of it. Flat, drawn in one pass, and still when nobody's looking.
   Each answer that comes in sends a ring through it: the grade's color for a yes, red for a no. */
{
  const AX = window.AX,
    reduced = matchMedia('(prefers-reduced-motion:reduce)').matches
  /* deep, middle, bright. Middle is the grade's own color, pulled down so white cards sit on it */
  const RAMP = {
    'A+': ['#04302A', '#0B7F63', '#7CF2BE'],
    A: ['#07301F', '#137D48', '#8FF0A6'],
    B: ['#222E0B', '#5F8420', '#D3F290'],
    C: ['#38240A', '#A96A0E', '#FFD27C'],
    D: ['#3C1A0A', '#B5480F', '#FFB083'],
    F: ['#380D0D', '#AF2A29', '#FF9C92'],
    '': ['#242423', '#4A4A47', '#A5A49E'],
  }
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255),
    flat = (g) => RAMP[g].flatMap(rgb)
  const FS = `precision highp float;uniform vec2 R,C,M;uniform float D,T,L,H,B,Y0,I,Z;uniform vec3 bg,K[3],J[3],F,no;uniform float V,G,U,X;uniform vec4 P[8];uniform sampler2D A,W;
float sq(float x){return x*x;}
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float f4(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*n(p);p=p*2.03+vec2(17.1,9.2);a*=.5;}return v;}
void main(){vec2 px=vec2(gl_FragCoord.x,V*D-gl_FragCoord.y)/D,c=floor(px/C),f=fract(px/C),q=(c+.5)*C,p=q/560.;
float y=(q.y-Y0)/(R.y-Y0),t=T*.05;/* on a wide home page it climbs the side the words aren't on */y+=X*pow(smoothstep(.4,1.02,q.x/R.x),1.3)*(1.-smoothstep(.1,.7,y));
vec2 w=vec2(f4(p*1.25+vec2(0.,t)),f4(p*1.25+vec2(5.2,1.3-t*.8)));
float v=f4(p*vec2(1.15,2.1)+w*1.9+vec2(t*.5,-t*.35));
float env=smoothstep(-.34,.16,y),d=(v-.5)*(1.5+env*.5)+env*1.02-.5;
float hot=0.,bad=0.;for(int i=0;i<8;i++){if(P[i].z<0.)continue;float r=length(q-P[i].xy),k=P[i].z*520.,g=exp(-sq((r-k)/46.))*(1.-smoothstep(.0,1.25,P[i].z));hot+=g;bad+=g*P[i].w;}
float fr=length(q-F.xy)+(h(c+7.)-.5)*70.+(n(p*4.)-.5)*150.,nw=F.z<0.?1.:step(fr,F.z);if(F.z>=0.)hot+=exp(-sq((fr-F.z)/34.))*.8;d+=min(hot,1.2)*G;d+=H*.5*exp(-sq(length(q-M)/120.));
float s=B<0.?0.:exp(-sq((q.x/R.x-B)*7.));d+=s*.55*env;
d*=L;/* it thins out before the torn edge, so it never looks cut off */d-=1.15*pow(1.-smoothstep(Z*.45,Z*.45+U,R.y-q.y),1.6);float j=h(c+3.)*.1,e=floor((d+j)*9.)/9.;
vec3 c0=mix(J[0],K[0],nw),c1=mix(J[1],K[1],nw),c2=mix(J[2],K[2],nw);float m=clamp(bad,0.,1.);c0=mix(c0,no*.35,m);c1=mix(c1,no,m);c2=mix(c2,no*1.3+.2,m);
float solid=smoothstep(.2,.24,e);vec3 fill=mix(c0,c1,smoothstep(.22,.74,e));fill=mix(fill,mix(c1,c2,.5),smoothstep(.72,.98,e));fill=mix(fill,c2,smoothstep(.98,1.16,e));
vec3 base=mix(bg,fill,solid*(.55+.45*smoothstep(.2,.6,e)));
float code=texture2D(W,(vec2(c.x+floor(h(vec2(c.y,2.))*97.),c.y)+.5)/vec2(256.,128.)).r*255.;
vec2 g=vec2(mod(code,16.),floor(code/16.));float ink=texture2D(A,(g+f)/16.).a;
float on=step(.5,h(c*1.7+9.)+max(0.,e)*.2),lum=smoothstep(-.28,.16,d);
vec3 tc=mix(mix(bg,c1,.95),mix(c1,c2,.42),smoothstep(.1,.7,e));tc=mix(tc,c0,smoothstep(.98,1.12,e));
float a=ink*on*lum*mix(.5,.62,solid)*mix(.34,1.,smoothstep(I-90.,I+20.,q.y));gl_FragColor=vec4(mix(base,tc,a),1.);}`
  AX.Glow = class {
    constructor(words) {
      const cv = (this.cv = document.createElement('canvas')),
        gl = (this.gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' }))
      this.ok = !!gl
      this.k = flat('')
      this.old = this.k
      this.f0 = 0
      this.fo = [0, 0]
      this.L = 0
      this.lv = 1
      this.H = 0
      this.beam = -1
      this.P = []
      this.m = [-999, -999]
      this.t0 = performance.now()
      if (!gl) return
      const sh = (t, s) => {
          const x = gl.createShader(t)
          gl.shaderSource(x, s)
          gl.compileShader(x)
          if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) {
            console.warn(gl.getShaderInfoLog(x))
            this.ok = false
          }
          return x
        },
        p = gl.createProgram()
      gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'))
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS))
      gl.linkProgram(p)
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        this.ok = false
        return
      }
      gl.useProgram(p)
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
      gl.enableVertexAttribArray(0)
      gl.bindAttribLocation(p, 0, 'a')
      gl.vertexAttribPointer(gl.getAttribLocation(p, 'a'), 2, gl.FLOAT, false, 0, 0)
      this.u = {}
      for (const n of [
        'R',
        'C',
        'M',
        'D',
        'T',
        'L',
        'H',
        'B',
        'Y0',
        'I',
        'V',
        'G',
        'U',
        'Z',
        'X',
        'F',
        'bg',
        'K',
        'J',
        'no',
        'P',
        'A',
        'W',
      ])
        this.u[n] = gl.getUniformLocation(p, n)
      gl.uniform1i(this.u.A, 0)
      gl.uniform1i(this.u.W, 1)
      gl.uniform3fv(this.u.no, rgb('#E5423D'))
      this.words(words)
      this.io = new IntersectionObserver((e) => {
        this.on = e[0].isIntersecting
        this.kick()
      })
      this.io.observe(cv)
      this.ro = new ResizeObserver(() => {
        this.size()
        this.draw()
      })
      document.addEventListener('visibilitychange', () => this.kick())
      if (document.fonts)
        document.fonts.ready.then(() => {
          this.size(true)
          this.draw()
        })
      addEventListener(
        'pointermove',
        (e) => {
          if (!this.on || e.pointerType !== 'mouse') return
          const r = cv.getBoundingClientRect()
          this.m = [e.clientX - r.left, e.clientY - r.top]
          this.hot = this.m[1] < r.height && this.m[1] > 0
        },
        { passive: true },
      )
      cv.addEventListener('webglcontextlost', (e) => {
        e.preventDefault()
        this.ok = false
        cv.style.display = 'none'
      })
    }
    /* the words it's set in: the requests and answers behind the report in front of it */
    words(s) {
      if (!this.ok) return
      const { gl } = this,
        t = (s || ' ')
          .replace(/[^\x20-\x7e]+/g, ' ')
          .replace(/\s+/g, ' ')
          .toUpperCase(),
        a = new Uint8Array(256 * 128)
      for (let i = 0; i < a.length; i++) a[i] = t.charCodeAt(i % t.length)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.wt || (this.wt = gl.createTexture()))
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 256, 128, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, a)
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
        [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
        [gl.TEXTURE_WRAP_S, gl.REPEAT],
        [gl.TEXTURE_WRAP_T, gl.REPEAT],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v)
    }
    size(force) {
      const { gl, cv } = this
      const box = cv.parentElement
      if (!this.ok || !box || !box.clientWidth) return
      const d = Math.min(2, devicePixelRatio || 1),
        w = box.clientWidth,
        h = box.clientHeight,
        small = w < 700,
        cw = Math.round((small ? 7 : 8.5) * d) / d,
        ch =
          Math.round((small ? 12 : 14) * d) /
          d /* the canvas is taller than it needs to be and never shrinks. Changing its size shows a black frame on an iPhone */
      if (!force && this.w === w && this.d === d && h <= this.v) {
        this.h = h
        return
      }
      const v = this.w === w && this.d === d && this.v >= h ? this.v : Math.ceil((h + 260) / 256) * 256
      Object.assign(this, { w, h, v, d, cw, ch })
      cv.style.height = v + 'px'
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(v * d)) {
        cv.width = Math.round(w * d)
        cv.height = Math.round(v * d)
      }
      gl.viewport(0, 0, cv.width, cv.height)
      const W = Math.round(cw * d),
        H = Math.round(ch * d),
        a = document.createElement('canvas'),
        g = a.getContext('2d')
      a.width = W * 16
      a.height = H * 16
      g.font = `500 ${Math.round(Math.min(ch * 0.74, cw * 1.5) * d)}px "Geist Mono",ui-monospace,monospace`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = '#fff'
      for (let i = 32; i < 127; i++) g.fillText(String.fromCharCode(i), ((i % 16) + 0.5) * W, ((i >> 4) + 0.54) * H)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.at || (this.at = gl.createTexture()))
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a)
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v)
    }
    /* put it behind something, in a grade's color */
    mount(box, grade, words) {
      if (!this.ok) {
        box.dataset.g = grade
        return
      }
      if (this.cv.parentElement !== box) {
        this.ro.disconnect()
        box.prepend(this.cv)
        this.size()
        this.ro.observe(box)
      }
      if (words) this.words(words)
      this.set(grade, true)
    }
    set(g, now, from) {
      const to = flat(g in RAMP ? g : g && g[0] in RAMP ? g[0] : '')
      this.lv = g ? 1 : 0.8
      if (now || reduced) {
        this.k = this.old = to
        this.f0 = 0
        if (reduced) this.L = this.lv
      } else if (to.join() !== this.k.join()) {
        /* the new color spreads out from the card, through the old one */ this.old = this.k
        this.k = to
        this.f0 = performance.now()
        const b = this.cv.getBoundingClientRect(),
          c = from && from.getBoundingClientRect()
        this.fo = c ? [c.left + c.width / 2 - b.left, c.top + Math.min(c.height, 260) / 2 - b.top] : [this.w / 2, this.h / 2]
      }
      this.kick()
      this.draw()
    }
    ring(el, bad) {
      if (reduced || !this.ok) return
      const a = el.getBoundingClientRect(),
        b = this.cv.getBoundingClientRect()
      this.P.push([a.left + a.width / 2 - b.left, a.top + a.height / 2 - b.top, performance.now(), bad ? 1 : 0])
      if (this.P.length > 8) this.P.shift()
    }
    scan(on) {
      this.beam = on && !reduced ? 0 : -1
      this.b0 = performance.now()
    }
    kick() {
      if (!this.raf && this.ok && this.on && !document.hidden && !reduced) {
        this.last = 0
        this.raf = requestAnimationFrame(this.tick)
      }
    }
    tick = (t) => {
      this.raf = 0
      if (!this.on || document.hidden) return
      if (t - (this.last || 0) > 30) {
        this.last = t
        this.L += (this.lv - this.L) * 0.045
        this.H += ((this.hot ? 1 : 0) - this.H) * 0.1
        if (this.beam >= 0) this.beam = (((t - this.b0) / 1500) % 1.3) - 0.15
        this.draw(t)
      }
      this.raf = requestAnimationFrame(this.tick)
    }
    draw(t = performance.now()) {
      const { gl, u } = this
      if (!this.ok || !this.w) return
      const bg = AX.dark() ? '#171717' : '#232323',
        P = new Float32Array(32).fill(-1)
      this.P.forEach((p, i) => P.set([p[0], p[1], (t - p[2]) / 1000 > 1.3 ? -1 : Math.max(0, (t - p[2]) / 1000), p[3]], i * 4))
      const w = this.cv.parentElement.nextElementSibling,
        sm = this.w < 700,
        h = w.querySelector('.rtop .gcard') || w.querySelector('[data-rise]'),
        y0 = h
          ? h.getBoundingClientRect().top -
            this.cv.getBoundingClientRect().top +
            (h.matches('.gcard') ? (sm ? 60 : h.offsetHeight * 0.74) : 0)
          : this.h * 0.3
      gl.uniform2f(u.R, this.w, this.h)
      gl.uniform2f(u.C, this.cw, this.ch)
      gl.uniform2f(u.M, ...this.m)
      gl.uniform1f(u.D, this.d)
      gl.uniform1f(u.T, reduced ? 40 : (t - this.t0) / 1000 + 40)
      gl.uniform1f(u.L, this.L)
      gl.uniform1f(u.H, this.H)
      gl.uniform1f(u.B, this.beam)
      gl.uniform1f(u.I, y0)
      gl.uniform1f(u.Y0, this.w < 700 ? y0 - 120 : y0)
      gl.uniform3fv(u.bg, rgb(bg))
      gl.uniform3fv(u.K, new Float32Array(this.k))
      gl.uniform3fv(u.J, new Float32Array(this.old))
      const far = Math.hypot(this.w, this.h) + 160,
        a = this.f0 ? (t - this.f0) / 1500 : 2
      if (a >= 1) this.f0 = 0
      gl.uniform3f(u.F, this.fo[0], this.fo[1], a >= 1 ? -1 : (1 - (1 - Math.max(0, a)) ** 2) * far)
      gl.uniform1f(u.V, this.v)
      const eg = w.parentElement.querySelector(':scope>.edge')
      gl.uniform1f(u.Z, eg ? eg.clientHeight : 0)
      gl.uniform1f(u.X, this.w > 940 && w.parentElement.classList.contains('hh') ? 0.92 : 0)
      gl.uniform1f(u.U, this.w < 700 ? 200 : 270)
      gl.uniform1f(u.G, this.w < 700 ? 0.42 : 0.7)
      gl.uniform4fv(u.P, P)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
  }
}
