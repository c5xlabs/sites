// The rendered scene, relit live. One fixed canvas draws the frozen lake behind the hero and, below its edge, the
// inside of the ice behind the rest of the page.
const PLATE = [1800, 1000], FEET = 672;

const COMMON = `#version 300 es
precision highp float; precision highp int;
const vec3 R = vec3(1,0,0), F = vec3(0,.999451,-.033140), U = vec3(0,.033140,.999451), E0 = vec3(0,-18.1,2.15);
const vec3 L0 = vec3(-6.2,-21.,3.9);
uniform vec3 uEye, uLamp, uAim; uniform vec2 uCone; uniform float uLevel, uAmb;
vec2 project(vec3 p, vec3 e){ vec3 d = p - e; float z = dot(d,F); return vec2(900.+1950.*d.x/z, 500.-1950.*dot(d,U)/z); }
float cone(vec3 p){ vec3 a = normalize(uAim-uLamp); return smoothstep(uCone.y, uCone.x, dot(normalize(p-uLamp), a)); }
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
`;

const QUAD = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p,0,1); }`;

const LAKE = COMMON + `
uniform sampler2D uPlate, uMaps, uBehind, uLake;
uniform vec2 uRes; uniform vec4 uView; // screen height in css px, scale, feet y, scroll
uniform float uDpr, uTime, uEdge, uHasLake; uniform vec2 uPointer; uniform vec2 uTilt; uniform float uReach, uPlateLod;
out vec4 o;
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
vec4 mapsA(vec2 pp, float lod){ return textureLod(uMaps, vec2(pp.x/1800., clamp(pp.y,1.,995.)/2000.), lod); }
vec3 plate(vec2 pp){ return textureLod(uPlate, clamp(pp,vec2(1.5),vec2(1798.5,998.5))/vec2(1800,1000), uPlateLod).rgb; }
vec4 mapsB(vec2 pp, float lod){ return textureLod(uMaps, vec2(pp.x/1800., .5+clamp(pp.y,1.,999.)/2000.), lod); }

vec3 lake(vec2 q, vec2 pp){   // the lake past the edge of the picture
  vec3 t = texture(uLake, q/13.+vec2(.13,.47)).rgb * uHasLake;
  float side = smoothstep(1500., 200., pp.x);
  float close = smoothstep(640., 960., pp.y);
  vec3 c = mix(vec3(.0012,.003,.006), vec3(.0065,.034,.068), side*close);
  return c + vec3(.62,.74,.86)*(t.r*.20 + t.g*.24)*mix(.35,1.,side)*mix(.12,1.,close);
}

vec3 scene(vec2 sp){
  vec2 pp0 = vec2((sp.x - uView.x)/uView.y + 902., (sp.y - uView.z)/uView.y + ${FEET}.);
  vec3 ray = normalize(F + R*(pp0.x-900.)/1950. - U*(pp0.y-500.)/1950.);
  vec3 e = uEye;
  // the letters: walk to the depth that the picture has there
  float y = -.55; vec2 pp = pp0; vec3 P;
  for(int i=0;i<4;i++){ P = e + ray*((y-e.y)/ray.y); pp = project(P,E0); y = mix(y,(mapsA(pp,1.).b-.5)*1.6,.8); }
  float inside = step(1.,pp.x)*step(pp.x,1799.)*step(1.,pp.y)*step(pp.y,999.);
  vec4 m = mapsB(pp,0.)*inside; vec2 mk = m.rg;
  float tg = (.02-e.z)/ray.z;
  bool ground = ray.z < 0. && tg < 90.;
  vec3 Q = e + ray*(ground ? tg : 60.);
  vec2 bp = project(Q,E0);
  float word = smoothstep(.35,.75,max(mk.r,mk.g));
  vec3 col = vec3(0); float far = 1.;
  if(word < 1.){
    float hid = smoothstep(.02,.2,mapsB(bp,1.5).r+mapsB(bp,1.5).g);
    vec2 bu = clamp(bp,vec2(2),vec2(1798,998))/vec2(1800,1000);
    vec3 base = lin(mix(plate(bp), textureLod(uBehind,bu,0.).rgb, hid*step(bp.y,${FEET}.+1.)));
    if(ground){
      float out_ = max(smoothstep(900.,992.,bp.y), max(smoothstep(60.,4.,bp.x),smoothstep(1740.,1796.,bp.x)));
      if(out_>0.) base = mix(base, lake(Q.xy,bp), out_);
      // what the ice mirrors is lit where it stands, not where its image lies
      vec3 md = vec3(ray.xy,-ray.z); vec3 M = Q + md*((-.6-Q.y)/md.y);
      float refl = 0.;
      if(Q.y < -.6 && M.z < 2.5) refl = clamp(mapsB(project(M,E0),3.5).r*1.3,0.,1.)*(1.-out_);
      float g = mix(cone(Q), cone(M), refl);
      vec3 amb = mix(vec3(.55,.8,1.2),vec3(.8,.95,1.1),refl)*uAmb;
      col = base*(amb + g*1.06);
      // the lamp's own streak on the ice
      vec3 h = normalize(normalize(uLamp-Q)+normalize(e-Q));
      col += vec3(.75,.88,1.)*pow(max(h.z,0.),220.)*.04*g;
      far = smoothstep(26.,75.,tg);
    }
    col = mix(col, base*uAmb*.8, far);
  }
  // thin snow in the air shows the beam
  float air = 0.; float lim = ground ? tg : 60.;
  for(int i=0;i<6;i++){ float t = 7.+float(i)*6.; if(t<lim) air += cone(e+ray*t)*(1.2-float(i)*.13); }
  col += far* lin(texture(uBehind,clamp(bp,vec2(2),vec2(1798,998))/vec2(1800,1000)).rgb)*.18*air;
  col += vec3(.55,.75,1.)*air*.00055;

  if(word > 0.){
    vec2 nn = mapsA(pp,.5).rg*2.-1.; vec3 n = vec3(nn.x, -sqrt(max(0.,1.-dot(nn,nn))), nn.y);
    float snow = mk.g, ice = 1.-snow;
    vec2 bend = (mapsA(pp,4.).rg*2.-1.)*uTilt.x*1.6*ice;             // the inside slides against the surface as you move
    vec3 c = lin(plate(pp+vec2(bend.x,-bend.y)));
    vec3 l0 = normalize(L0-P), l1 = normalize(uLamp-P), v = normalize(e-P);
    vec2 ns = mapsA(pp,3.).rg*2.-1.; vec3 nl = normalize(mix(n, vec3(ns.x,-sqrt(max(0.,1.-dot(ns,ns))),ns.y), ice*.85));
    float d0 = max(dot(nl,l0),0.), d1 = max(dot(nl,l1),0.);
    float turn = clamp((.16+d1)/(.16+d0), .25, 1.9);
    turn = mix(turn, mix(1.,turn,.42), ice);
    float g = cone(P), wide = smoothstep(uCone.y-.05, uCone.x, dot(normalize(P-uLamp),normalize(uAim-uLamp)));
    vec3 lit = c*g*turn;
    // ice carries light sideways, so it glows past the edge of the beam
    lit += c*vec3(.35,.72,1.15)*ice*max(wide-g,0.)*.42;
    lit += c*mix(vec3(.75,.92,1.2),vec3(.5,.8,1.35),ice)*uAmb;
    vec2 cell = floor(pp/3.); float ph = 2.4*sin(pp.x*.041+1.3*sin(pp.y*.03)) + 2.*sin(pp.y*.053+pp.x*.02);
    float tw = .5+.5*sin(ph + dot(vec2(uLamp.x-uEye.x*6., uAim.x*.8), vec2(1.1,1.7)) + uTime*.25);
    vec3 h = normalize(l1+v);
    lit += vec3(.9,.97,1.)*smoothstep(.2,.75,m.b)*ice*g*tw*tw*1.1;
    lit += vec3(.8,.93,1.)*pow(max(dot(normalize(n+nl*1.5),h),0.),90.)*ice*g*.05;
    lit += vec3(1.)*snow*g*step(.985,hash(cell+3.))*tw*tw*.35;
    col = mix(col, max(lit,0.), word);
  }
  return col*uLevel;
}

vec3 slab(vec2 sp){   // inside the ice, below the cut
  float d = sp.y - uEdge, w = max(uRes.x/uDpr,700.);
  vec2 s = vec2(sp.x - uRes.x/uDpr*.5, d + 40.);
  vec2 par = uTilt*vec2(-1.,1.);
  vec3 c = mix(vec3(.0013,.0066,.0135), vec3(.0006,.0020,.0046), smoothstep(0.,2600.,d));
  float r = length((sp-uPointer)/vec2(1.2,1.)); float lamp = exp(-r*r/(uReach*uReach));
  float top = exp(-d/300.);
  // light comes down from the lake in broad, uneven shafts
  float shaft = texture(uLake, vec2((s.x+d*.22)/5200.+.12, .31+d/60000.)).g*uHasLake + .25;
  c += vec3(.0055,.030,.056)*exp(-d/360.)*(.35+shaft*1.6);
  vec3 a = texture(uLake, (s + par*10.)/1500.).rgb;
  vec3 b = texture(uLake, (s.yx*vec2(.7,1.)*.86 + par.yx*18. + 300.)/1180.).rgb;
  vec3 e = texture(uLake, (s*.6 + par*28. + vec2(90.,sp.y*.10))/760.).rgb;
  float lines = a.r*a.r*1.1 + b.r*.13;
  float gas = a.b*.75 + e.b*.35;
  float fog = a.g*.5 + e.g*.22;
  float thin = mix(1.,.22,smoothstep(300.,3200.,d)); lines *= thin; gas *= mix(1.,1.7,smoothstep(300.,3200.,d)); fog *= mix(1.,.6,smoothstep(300.,3200.,d));
  float k = .020 + top*.30 + lamp*.27;
  c += vec3(.42,.70,.95)*lines*k*.62*uHasLake;
  c += vec3(.50,.78,1.)*gas*(k*.8+.012)*.36*uHasLake;
  c += vec3(.20,.45,.72)*fog*k*.20*uHasLake;
  c += vec3(.006,.028,.055)*lamp*.6;
  return c;
}

void main(){
  vec2 sp = vec2(gl_FragCoord.x, uRes.y-gl_FragCoord.y)/uDpr;
  float rag = 3.*sin(sp.x*.011)+2.*sin(sp.x*.027+1.)+1.2*sin(sp.x*.071)+.5*sin(sp.x*.23+2.);
  float edge = uEdge - 7. - rag;
  vec3 c = vec3(0); float cut = clamp((sp.y-edge)*uDpr+.5,0.,1.);
  if(cut < 1.) c = scene(sp + vec2(0,uView.w));
  if(cut > 0.) {
    vec3 k = slab(sp);
    float d = max(sp.y-edge,0.);
    float lit = .22 + .78*exp(-pow((sp.x-uPointer.x)/(uReach*1.5),2.));
    float n = texture(uLake,vec2(sp.x/420.,d/300.+.2)).g*uHasLake, bite = texture(uLake,vec2(sp.x/300.,d/420.+.6)).g*uHasLake;
    k += vec3(.62,.80,.95)*(exp(-d/1.4)*.50 + exp(-d/(5.+26.*n+20.*bite))*.16)*lit;
    c = mix(c,k,cut);
  }
  c = c/(1.+max(c-.75,0.)*.6);
  c = pow(max(c,0.), vec3(1./2.2));
  o = vec4(c + (hash(gl_FragCoord.xy+fract(uTime))-.5)/255., 1);
}`;

const SNOW_V = COMMON + `
in vec4 a; in vec4 b; // place in the box 0..1 and a seed; layer, size, speed, phase
uniform vec4 uView; uniform vec2 uRes; uniform float uDpr, uTime; uniform vec4 uBox, uQuiet; // half width, height, per unit of depth
out float vA; out float vBehind; out float vSoft; out vec2 vPP; out float vSeed;
void main(){
  float near = b.x<.5 ? 2.6 : b.x<1.5 ? 8. : 22., far = b.x<.5 ? 8. : b.x<1.5 ? 22. : 58.;
  vec3 box = vec3(2.*uBox.x*far+2., far-near, uBox.y*far+2.3);
  vec3 wind = vec3(.45,-1.9,-.85)*(b.x>1.5?.8:1.)*b.z;
  vec3 q = mod(a.xyz*box + wind*uTime, box);
  float sw = .06+.16*a.w, rt = 1.2+1.2*b.w;
  vec3 P = vec3(q.x-box.x*.5+sin(uTime*rt+b.w*50.)*sw, E0.y+near+q.y, q.z+cos(uTime*rt*.7+a.w*40.)*sw*.3);
  vec2 pp = project(P,uEye); float dist = dot(P-uEye,F);
  vec2 sp = vec2((pp.x-902.)*uView.y+uView.x, (pp.y-${FEET}.)*uView.y+uView.z-uView.w);
  gl_Position = vec4(sp.x*uDpr/uRes.x*2.-1., 1.-sp.y*uDpr/uRes.y*2., 0, 1);
  float edgeY = min(smoothstep(0.,.12,q.y/box.y), smoothstep(1.,.88,q.y/box.y));
  float real = b.y*1950./dist*max(uView.y,.42)*(b.x>1.5?1.55:b.x>.5?1.5:1.1);
  float soft = clamp(abs(1./dist-1./17.5)*13.,0.,2.4)*max(uView.y,.5) + .35;
  float size = max(real+soft, 1.7);
  gl_PointSize = min(size*2.3*uDpr, 64.);
  float c = cone(P);
  vA = (uAmb*1.1 + c*1.15)*edgeY*uLevel*min(1.,(real*real+.12)/(size*size)*1.75)*(b.x>1.5?.62:.86);
  vA *= smoothstep(2.6,4.6,dist);
  vec2 qs = sp+vec2(0,uView.w); vec2 qd = max(max(uQuiet.xy-qs, qs-uQuiet.zw),0.); vA *= mix(.30,1.,smoothstep(0.,70.,length(qd)))*mix(.35,1.,smoothstep(50.,110.,qs.y));   // calmer behind the words
  vBehind = step(0.,P.y); vSoft = soft/size; vPP = project(P,E0); vSeed = a.w*6.283;
  if(P.z < .03) gl_Position = vec4(2,2,2,1);
}`;
const SNOW_F = COMMON + `
in float vA; in float vBehind; in float vSoft; in vec2 vPP; in float vSeed; out vec4 o;
uniform sampler2D uMaps; uniform float uEdge, uDpr; uniform vec2 uRes; uniform vec4 uView;
void main(){
  if((uRes.y-gl_FragCoord.y)/uDpr > uEdge-6.) discard;
  vec2 q = gl_PointCoord*2.-1.; float an = atan(q.y,q.x);
  float r = length(q)*(1.+.07*sin(an*2.+vSeed)+.045*sin(an*3.-vSeed*2.));
  float k = smoothstep(.95, mix(.55,.15,clamp(vSoft,0.,1.)), r);
  if(vBehind>.5){
    vec2 s = vec2(gl_FragCoord.x, uRes.y-gl_FragCoord.y)/uDpr + vec2(0,uView.w);
    vec2 pp = vec2((s.x-uView.x)/uView.y+902., (s.y-uView.z)/uView.y+${FEET}.);
    pp += (uEye.xz-E0.xz)*vec2(1,-1)*110.;
    if(pp.y>0.&&pp.y<1000.){ vec2 m = texture(uMaps, vec2(pp.x/1800.,.5+pp.y/2000.)).rg; k *= 1.-smoothstep(.3,.7,max(m.r,m.g)); }
  }
  o = vec4(vec3(.93,.965,1.)*vA*k, 0);   // added to the picture
  o.rgb = min(o.rgb,1.);
}`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); gl.attachShader(p, sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}

async function texture(gl, unit, source, { repeat = false, mips = true } = {}) {
  const bitmap = source instanceof HTMLImageElement ? source
    : await createImageBitmap(await (await fetch(source)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (mips) gl.generateMipmap(gl.TEXTURE_2D);
  if (repeat) {
    const x = gl.getExtension('EXT_texture_filter_anisotropic');
    if (x) gl.texParameteri(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }
}

const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;

/** Where the picture sits in a viewport: centred, and the size at which the walk through the C5X Labs gate ends, so
    that this page opens on the view the other one closes with. The plain image is placed by the same numbers in CSS. */
export function framing(w, h) {
  const scale = Math.min(Math.max(w / PLATE[0], h / PLATE[1]) / .97, w / (PLATE[0] * .66));
  return { x: w / 2 + 2 * scale, scale, feet: h / 2 + (FEET - 500) * scale };
}

/** Starts the scene on `canvas` behind `hero`, beginning from the decoded `plate` picture. `images` gives the addresses
    of the other pictures: `maps`, `behind`, `lake`, and `lakePhone`. Throws when it cannot start. */
export async function start({ canvas, plate, hero, images }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no WebGL 2');
  const phone = Math.min(innerWidth, screen.width) < 700;
  const lakeProgram = program(gl, QUAD, LAKE), snowProgram = program(gl, SNOW_V, SNOW_F);
  await plate.decode();
  await Promise.all([
    texture(gl, 0, plate, { mips: true }), texture(gl, 1, images.maps), texture(gl, 2, images.behind, { mips: false }),
  ]);
  if (gl.isContextLost()) throw new Error('the graphics context was lost');
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  let hasLake = 0, lakeAt = 0;
  const loadLake = () => texture(gl, 3, phone ? images.lakePhone : images.lake, { repeat: true })
    .then(() => { lakeAt = performance.now() - (paused ? 700 : 0); wake(); });

  const quad = gl.createVertexArray(); gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  let at = gl.getAttribLocation(lakeProgram.p, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);

  const layers = phone ? [[260, .0065, .020], [2600, .004, .017], [6500, .007, .021]] : [[460, .0065, .021], [7500, .0045, .019], [17000, .007, .021]];
  const count = layers.reduce((n, l) => n + l[0], 0), data = new Float32Array(count * 8);
  let seed = 7; const rnd = () => ((seed = Math.imul(seed ^ seed >>> 15, seed | 1), seed ^= seed + Math.imul(seed ^ seed >>> 7, seed | 61)), ((seed ^ seed >>> 14) >>> 0) / 4294967296);
  const flakes = layers.flatMap(([n, small, big], l) => Array.from({ length: n }, () =>
    [Math.random(), Math.random(), Math.random(), Math.random(), l, small + (big - small) * Math.random() ** 3, .75 + Math.random() * .5, Math.random()]));
  for (let i = flakes.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0;[flakes[i], flakes[j]] = [flakes[j], flakes[i]]; }
  data.set(flakes.flat());
  const snow = gl.createVertexArray(); gl.bindVertexArray(snow);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  for (const [i, name] of ['a', 'b'].entries()) {
    at = gl.getAttribLocation(snowProgram.p, name); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 32, i * 16);
  }

  // Quality steps down when frames run long.
  const most = Math.min(devicePixelRatio || 1, phone ? 2 : 1.75);
  let quiet = [-1e4, -1e4, -1e4, -1e4], quality = most, w = 0, h = 0, view, heroHeight = 0, share = 1;
  const resize = () => {
    w = canvas.clientWidth; h = canvas.clientHeight; heroHeight = hero.offsetHeight; view = framing(w, heroHeight);
    const words = [...hero.querySelectorAll('[data-quiet]')].map(e => e.getBoundingClientRect()), top = hero.getBoundingClientRect().top;
    if (words.length) quiet = [Math.min(...words.map(b => b.left)), Math.min(...words.map(b => b.top)) - top, Math.max(...words.map(b => b.right)), Math.max(...words.map(b => b.bottom)) - top];
    canvas.width = Math.round(w * quality); canvas.height = Math.round(h * quality); wake();
  };

  const pointer = { x: .5, y: .5, seen: -1e9 }, smooth = { ax: 0, az: 1.2, lx: -6.2, ex: 0, ez: 0, px: 0, py: 0, narrow: 0 };
  addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.seen = performance.now(); wake();
  }, { passive: true });
  let touch = null;
  hero.addEventListener('touchmove', e => {
    touch = e.touches[0]; pointer.x = touch.clientX; pointer.y = touch.clientY; pointer.seen = performance.now();
  }, { passive: true });

  let running = false, frame = 0, last = 0, began = performance.now(), clock = 40, slow = [], stats = { frames: [], quality: () => quality };
  const visible = { hero: true };
  const set = (prog, eye, lamp, aim, inner, outer, level, amb, scroll, lampPage) => {
    const { u } = prog; gl.useProgram(prog.p);
    gl.uniform3f(u.uEye, ...eye); gl.uniform3f(u.uLamp, ...lamp); gl.uniform3f(u.uAim, ...aim);
    gl.uniform2f(u.uCone, Math.cos(inner), Math.cos(outer)); gl.uniform1f(u.uLevel, level); gl.uniform1f(u.uAmb, amb);
    gl.uniform2f(u.uRes, canvas.width, canvas.height); gl.uniform1f(u.uDpr, canvas.width / w);
    gl.uniform4f(u.uView, view.x, view.scale, view.feet, scroll); gl.uniform1f(u.uTime, clock);
    gl.uniform1f(u.uEdge, heroHeight - scroll);
    if (u.uBox) gl.uniform4f(u.uBox, w / 2 / view.scale / 1950 * 1.04, (view.feet / view.scale + 110) / 1950, 0, 0);
    if (u.uQuiet) gl.uniform4f(u.uQuiet, ...quiet);
    if (u.uPlate) { gl.uniform1i(u.uPlate, 0); gl.uniform1i(u.uBehind, 2); gl.uniform1i(u.uLake, 3); }
    if (u.uMaps) gl.uniform1i(u.uMaps, 1);
    if (u.uHasLake) gl.uniform1f(u.uHasLake, hasLake);
    if (u.uPlateLod) gl.uniform1f(u.uPlateLod, Math.max(0, Math.log2(plate.naturalWidth / 1800 / view.scale / (canvas.width / w)) - .35));
    if (u.uPointer) { gl.uniform2f(u.uPointer, ...lampPage); gl.uniform2f(u.uTilt, smooth.ex / .4, smooth.ez / .2); gl.uniform1f(u.uReach, Math.min(430, Math.max(230, w * .3))); }
  };

  function draw(now) {
    frame = 0; if (!running) return;
    // Paused, time stands still: a frame redraws the same moment where the page now is, and asks for no next one.
    const gap = now - last; last = now; const dt = paused ? 0 : Math.min(.05, gap / 1000); clock += dt;
    if (gap < 250 && !paused) govern(gap);
    if (lakeAt) hasLake = ease((now - lakeAt) / 700);
    const since = ((paused ? pausedAt : now) - began) / 1000, scroll = Math.max(0, scrollY), p = Math.min(1, scroll / heroHeight);
    const idle = 1 - ease((2600 - (now - pointer.seen)) / 1400), inHero = pointer.y + scroll < heroHeight;
    // Where the lamp points: at the pointer, or on its own slow way along the word.
    const toWorld = 18.1 / 1950 / view.scale;
    const px = (pointer.x - view.x) * toWorld, pz = (view.feet - pointer.y - scroll) * toWorld;
    const follow = pointer.seen > 0 && inHero ? 1 - idle : 0;
    // The first moments are the picture as it was lit; then the light gathers into the lamp and sets off.
    const whole = 1 - ease((since - 1) / 3.6), wander = Math.sin(Math.max(0, since - 1) * .33) * 3.4;
    const gx = mix(wander, Math.max(-8, Math.min(8, px)), follow), gz = mix(1.15, Math.max(-1.5, Math.min(5, pz)), follow);
    const k = 1 - Math.exp(-dt * 5), slowK = 1 - Math.exp(-dt * 2.2);
    smooth.ax += (gx - smooth.ax) * k; smooth.az += (gz - smooth.az) * k;
    smooth.lx += (mix(-6.2 + wander * .5, -px * .5 - 2.4, follow) - smooth.lx) * k;
    smooth.narrow += (follow - smooth.narrow) * slowK;
    const nx = pointer.seen > 0 ? (pointer.x / w - .5) * 2 : 0, ny = pointer.seen > 0 ? (pointer.y / h - .5) * 2 : 0;
    smooth.ex += (mix(Math.sin(since * .21) * .18, nx * .42, 1 - idle) - smooth.ex) * slowK;
    smooth.ez += (mix(0, -ny * .16, 1 - idle) - smooth.ez) * slowK;
    const hx = pointer.seen > 0 ? pointer.x : w * (.5 + .3 * Math.sin(since * .13)), hy = pointer.seen > 0 ? pointer.y : h * .42;
    if (!smooth.px) { smooth.px = hx; smooth.py = hy; } smooth.px += (hx - smooth.px) * k; smooth.py += (hy - smooth.py) * k;

    const eye = [smooth.ex, -18.1, 2.15 + smooth.ez + p * .25], lamp = [smooth.lx, -21, 3.9], aim = [smooth.ax, 0, smooth.az];
    const spread = w < 700 ? .9 : 1;
    const inner = mix(mix(.10, .035, smooth.narrow) * spread, .42, whole), outer = mix(mix(.40, .29, smooth.narrow) * spread, .80, whole);
    const level = 1, amb = mix(.15, .17, smooth.narrow), args = [eye, lamp, aim, inner, outer, level, amb, scroll, [smooth.px, smooth.py]];
    gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.BLEND);
    set(lakeProgram, ...args); gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (scroll < heroHeight - 6) {
      set(snowProgram, ...args); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      gl.bindVertexArray(snow); gl.drawArrays(gl.POINTS, 0, count * share | 0);
    }
    if (canvas.style.opacity !== '1') canvas.style.opacity = '1';
    // Under the ice nothing moves by itself: draw only while something changes.
    const still = scroll >= heroHeight && now - Math.max(pointer.seen, lastScroll) > 1200 && !(lakeAt && hasLake < 1);
    if (!still && !paused) frame = requestAnimationFrame(draw); else running = false;
  }
  function govern(gap) {
    stats.frames.push(gap); if (stats.frames.length > 600) stats.frames.shift();
    slow.push(gap); if (slow.length < 45) return;
    const mid = slow.sort((a, b) => a - b)[22]; slow = [];
    if (mid > 21 && (quality > .7 || share > .5)) { quality = Math.max(.7, quality * .84); share = Math.max(.5, share * .85); resize(); }
  }
  let lastScroll = -1e9, onScreen = true;
  let paused = false, pausedAt = 0, lost = false;
  function wake() { if (lost || running || document.hidden || !onScreen) return; running = true; last = performance.now(); if (!frame) frame = requestAnimationFrame(draw); }
  function rest() { running = false; cancelAnimationFrame(frame); frame = 0; }
  addEventListener('scroll', () => { lastScroll = performance.now(); wake(); }, { passive: true });
  document.addEventListener('visibilitychange', () => document.hidden ? rest() : wake());
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; rest(); canvas.style.display = 'none'; document.documentElement.dataset.scene = 'still'; });
  new ResizeObserver(resize).observe(canvas); new ResizeObserver(resize).observe(hero);
  resize();
  return {
    loadLake, stats, pointer,
    /** Holds the scene at its current moment until `resume()`. Scrolling and resizing still redraw that moment, so
        what lies behind the page keeps up with it. */
    pause() { if (paused) return; paused = true; pausedAt = performance.now(); rest(); wake(); },
    resume() { if (!paused) return; began += performance.now() - pausedAt; paused = false; rest(); wake(); },
    get paused() { return paused; },
  };
}
