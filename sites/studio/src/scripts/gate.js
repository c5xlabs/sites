// The C5X Labs mark as a gate, ten units wide, standing on a dark floor. The visitor's side is warm and lit by a lamp
// that follows the pointer; the other side is Winter's night. Scrolling walks the camera through the opening on the
// right of the mark. The front outline is the logo kit's, taken from its measurements: only depth and light are added.
const VERT = `#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0,1);}`;
const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 res,shift,lamp;uniform float time,tanv,open,ready;uniform vec3 cam;uniform vec4 pic;uniform sampler2D ice;
const float H=.95,R=.09;
const vec3 GOLD=vec3(1.,.51,.022),PURPLE=vec3(.30,.008,.60),COLD=vec3(.36,.66,1.),BACK=vec3(7.,22.,-12.);

float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}

// The mark, in its own 100 x 100 square with y down. x: gold, y: purple. Negative inside.
vec2 mark(vec2 q){
  vec2 c=q-50.;float u=(c.x-c.y)*.70710678,v=(c.x+c.y)*.70710678,r=length(c);
  float box=max(abs(c.x),abs(c.y))-50.,fall=abs(u)-8.,rise=abs(v)-8.;
  float middle=max(fall,r-27.),tips=max(max(fall,50.-r),box),arms=max(max(rise,12.-abs(u)),box);
  float ring=max(max(r-46.,31.-r),12.-abs(v));
  ring=max(ring,min(u-8.,-v)>0.?min(u-8.,v):(v>0.?u-8.:-1e3));
  return vec2(min(middle,min(tips,arms)),ring);
}
vec2 flat2(vec2 w){return mark(vec2(w.x*10.+50.,100.-w.y*10.))*.1;}
float solid(vec3 p,out float gold){vec2 m=flat2(p.xy);gold=step(m.x,m.y);float d=min(m.x,m.y);vec2 q=vec2(d+R,abs(p.z)-H+R);return min(max(q.x,q.y),0.)+length(max(q,0.))-R;}
float solid(vec3 p){float g;return solid(p,g);}

bool hit(vec3 ro,vec3 rd,int steps,out float t){
  vec3 lo=(vec3(-5.05,-.05,-H)-ro)/rd,hi=(vec3(5.05,10.05,H)-ro)/rd,a=min(lo,hi),b=max(lo,hi);
  t=max(max(a.x,max(a.y,a.z)),0.);float end=min(b.x,min(b.y,b.z));if(end<t)return false;
  for(int i=0;i<steps;i++){float d=solid(ro+rd*t);if(d<.0025*(1.+t*.06))return true;t+=d*.92;if(t>end)break;}
  return false;
}
vec3 normal(vec3 p){vec2 e=vec2(.004,-.004);return normalize(e.xyy*solid(p+e.xyy)+e.yyx*solid(p+e.yyx)+e.yxy*solid(p+e.yxy)+e.xxx*solid(p+e.xxx));}

// How much of the cold light behind the gate reaches a point in front of it: follow the line back to the light and see
// whether it passes through an opening. The further from the gate, the softer the edge.
// The other side can only be seen, and only shines, through the gate.
float within(vec2 w){return 1.-smoothstep(4.1,5.5,length(w-vec2(0,5)));}
float through(vec3 p){
  if(p.z<-H)return 1.;
  vec3 d=BACK-p;float s=0.,soft=.05+.028*length(p.xy-vec2(0,5))+.03*p.z;
  for(int i=0;i<2;i++){float z=i==0?H*.8:-H*.8;if(p.z<z)continue;vec3 c=p+d*((z-p.z)/d.z);vec2 m=flat2(c.xy);s=max(s,1.-smoothstep(-soft,soft,min(m.x,m.y)));}
  return (1.-s)*within((p-d*(p.z/d.z)).xy);
}
vec3 picture(vec3 ro,vec3 rd){
  if(rd.z>-.01)return vec3(0);
  vec3 p=ro+rd*((pic.z-ro.z)/rd.z);vec2 uv=(p.xy-pic.xy)/vec2(pic.w,pic.w*.5556)+.5;
  vec3 c=vec3(0);
  vec2 e=smoothstep(vec2(0),vec2(mix(.22,.05,open),mix(.3,.12,open)),min(uv,1.-uv));
  if(uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.){c=texture(ice,vec2(uv.x,1.-uv.y)).rgb;c=pow(c,vec3(2.2))*e.x*e.y*ready*mix(1.5,1.,open);}
  float g=length((p.xy-pic.xy-vec2(0,1.))/vec2(17.,9.));
  return c+COLD*vec3(.05,.085,.13)*exp(-g*g*2.2)*(1.-open);
}
float snow(vec3 ro,vec3 rd){
  float s=0.;if(rd.z>-.05)return s;
  for(int i=0;i<5;i++){float z=-2.6-float(i)*float(i)*.9-float(i)*1.6;if(ro.z<z+.6)continue;
    float t=(z-ro.z)/rd.z;vec2 p=(ro+rd*t).xy;if(p.y<0.)continue;
    p+=vec2(sin(time*.35+float(i)*2.)*.35+time*.12,time*(.75+.1*float(i)));p*=1.35-float(i)*.09;p+=float(i)*17.3;
    vec2 c=floor(p),f=fract(p)-.5;float h=hash(c);if(h>.5)continue;vec2 j=(vec2(hash(c+3.1),hash(c+7.7))-.5)*.7;
    float r=.018+.03*hash(c+1.7),px=t*tanv*2./res.y;s+=(1.-smoothstep(r*.4,r+px,length(f-j)))*(.35+.65*hash(c+9.))*smoothstep(.6,2.2,ro.z-z);}
  return s;
}
vec3 lampAt(){return vec3(lamp.x*7.-1.,5.5+lamp.y*5.,8.5);}
vec3 metal(vec3 p,vec3 rd,float gold){
  vec3 n=normal(p);vec2 q=p.xy;
  vec2 g=vec2(q.x+q.y,q.x-q.y);float grain=gold>.5?noise(g*vec2(3.,46.)+7.)+noise(g*vec2(46.,3.)):noise(vec2(atan(q.y-5.,q.x)*9.,length(q-vec2(0,5))*48.))*2.;
  grain=grain*.5-.5;n=normalize(n+vec3(grain*.045,-grain*.045,0));
  vec3 base=gold>.5?GOLD:PURPLE,l=lampAt()-p;float d2=dot(l,l);l/=sqrt(d2);vec3 r=reflect(rd,n),h=normalize(l-rd);
  float nl=max(dot(n,l),0.),fall=95./(16.+d2);
  float rough=(gold>.5?.34:.26)+grain*.06,a=rough*rough,nh=max(dot(n,h),0.),den=nh*nh*(a*a-1.)+1.,spec=a*a/(3.14*den*den);
  float f=pow(1.-max(dot(n,-rd),0.),5.);
  // A tall soft panel up and to the left, which the metal mirrors.
  float panel=smoothstep(-.75,.35,r.y+.35*r.x)*smoothstep(-.6,.5,r.z);
  vec3 tint=mix(base,vec3(1),gold>.5?f:.04+f*.9);
  vec3 c=base*nl*fall*(gold>.5?.34:.62)*vec3(1.,.93,.84);
  c*=mix(.55,1.,smoothstep(-.5,7.,p.y));
  c+=tint*spec*nl*fall*(gold>.5?.26:.30)*vec3(1.,.93,.84);
  c+=tint*panel*(gold>.5?.10:.055);
  c+=base*(.02+.02*smoothstep(0.,9.,p.y));
  // The cold side, on every face that turns away from the lamp.
  vec3 b=normalize(vec3(4.2,7.,-15.)-p);float back=max(dot(n,b)*.75+.25,0.)*(1.-smoothstep(-.2,.9,n.z));
  c+=COLD*mix(vec3(1),base*1.6+.1,.62)*back*.62*(.35+.65*within(p.xy*.8+vec2(0,1)));
  return c;
}
void main(){
  vec2 s=(gl_FragCoord.xy*2.-res)/res.y;float dither=hash(gl_FragCoord.xy+fract(time)*61.);
  vec3 ro=cam,rd=normalize(vec3((s-shift)*tanv,-1.));
  float t,gold,far=70.;vec3 c;
  if(hit(ro,rd,64,t)){vec3 p=ro+rd*t;solid(p,gold);c=metal(p,rd,gold);far=t;}
  else{
    float gate=ro.z>0.?within((ro+rd*(ro.z/-rd.z)).xy):1.;gate=mix(1.,gate,smoothstep(0.,2.5,ro.z));
    c=picture(ro,rd)*gate+vec3(.0035,.0018,.007)*(1.-open)*.6;float near=0.;
    if(rd.y<-.001){
      t=-ro.y/rd.y;vec3 p=ro+rd*t;
      if(p.z>-16.){
        near=smoothstep(-15.,-3.5,p.z);
        float w=noise(p.xz*vec2(.7,1.5))+.5*noise(p.xz*vec2(2.3,4.7))+.25*noise(p.xz*vec2(9.,13.));
        vec3 n=normalize(vec3((w-.9)*.012,1.,(noise(p.zx*1.7+9.)-.5)*.012)),r=reflect(rd,n);
        float lit=through(p)*(p.z<-H?gate:1.),fr=.05+.95*pow(1.-max(dot(n,-rd),0.),5.);
        vec3 bl=BACK-p;float bd=length(bl);bl/=bd;float sp=pow(max(dot(r,bl),0.),26.);
        vec3 fl=vec3(.0035,.0018,.007);
        fl+=COLD*lit*(.16+.12*w)*exp(-max(p.z,0.)*.055)*exp(-abs(p.x-1.)*.045);
        fl+=COLD*lit*sp*.55;
        vec3 l=lampAt()-p;fl+=vec3(1.,.72,.42)*.010*max(l.y,0.)/length(l)*150./(40.+dot(l,l));
        float rt;if(hit(p+vec3(0,.004,0),r,34,rt)){vec3 q=p+r*rt;solid(q,gold);fl+=metal(q,r,gold)*(fr*.75+.20)*exp(-rt*.13);}
        // Contact shade under the two feet.
        vec2 ft=vec2(abs(p.x)-4.45,p.z);fl*=1.-.75*exp(-dot(ft,ft)*vec2(1.1,.8).x);
        c=mix(c,fl+c*.0,near);far=mix(70.,t,near);
      }
    }
    c+=snow(ro,rd)*vec3(.62,.8,1.)*(1.-near)*.8*gate*mix(1.,.55,open);
  }
  // Haze: step along the view and add the cold light that came through the openings.
  float a=max((ro.z-13.),0.)/max(-rd.z,.2);a=max(a,0.);float b=min(far,(ro.z+3.)/max(-rd.z,.05));
  if(b>a){float ray=0.,st=(b-a)/16.;for(int i=0;i<16;i++){vec3 p=ro+rd*(a+st*(float(i)+dither));if(p.y<0.)break;
    ray+=through(p)*exp(-max(p.z,0.)*.16)*exp(-.012*dot(p.xy-vec2(2.,5.),p.xy-vec2(2.,5.)));}
    c+=COLD*ray*st*.016*(1.-smoothstep(.55,.95,open));}
  vec3 raw=c;c*=.95;float m=max(max(c.r,c.g),max(c.b,1e-4)),k=m*(2.51*m+.03)/(m*(2.43*m+.59)+.14);c=mix(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14),c/m*k,.8);c=mix(c,raw,smoothstep(.4,1.,open));
  c=pow(clamp(c,0.,1.),vec3(1./2.2));
  c+=vec3(.047,.024,.086)*(1.-c)*.6*(1.-open);
  o=vec4(c+(dither-.5)/170.,1);
}`;

// Starts the walk on the studio page's `.walk` track. While the page is read, it already made the WebGL 2 context on the
// stage's canvas and set `.moving` on the root, so the page has the walk's height before the browser restores a scroll
// position or follows a link to `#winter`. This module draws, and gives the page back its still form when the walk
// cannot run, the graphics context is lost, or reduced motion is asked for at any time.
// The page imports this file by its address, not through the bundler, so it must stay one file with no imports: an
// import would fail in the browser and leave the page still.
export function start() {
	const root = document.documentElement;
	const track = document.querySelector('.walk');
	const stage = track?.querySelector('.stage');
	const canvas = stage?.querySelector('canvas');
	const img = document.querySelector('#winter img');
	const words = document.querySelector('.arrive');
	// Leaving the walk takes away the height it adds above the product. Keep the section at the top of the screen in
	// the same place while it goes.
	const sections = [...document.querySelectorAll('main section')];
	const keepPlace = change => {
		const at = sections.find(el => el.getBoundingClientRect().bottom > 0);
		const before = at?.getBoundingClientRect().top;
		change();
		if (at && scrollY > 0) scrollBy(0, at.getBoundingClientRect().top - before);
	};
	const toStill = () =>
		keepPlace(() => {
			root.classList.remove('moving');
			stage?.classList.remove('live');
			if (words) {
				words.style.opacity = '';
				words.style.pointerEvents = '';
			}
			canvas?.remove();
		});
	if (!root.classList.contains('moving')) return;
	const gl = canvas?.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
	if (!track || !stage || !img || !words || !gl || matchMedia('(prefers-reduced-motion: reduce)').matches) {
		return toStill();
	}
	const build = (type, text) => {
		const s = gl.createShader(type);
		gl.shaderSource(s, text);
		gl.compileShader(s);
		return s;
	};
	const prog = gl.createProgram();
	const v = build(gl.VERTEX_SHADER, VERT), f = build(gl.FRAGMENT_SHADER, FRAG);
	gl.attachShader(prog, v);
	gl.attachShader(prog, f);
	gl.bindAttribLocation(prog, 0, 'p');
	gl.linkProgram(prog);
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
		console.error(gl.getShaderInfoLog(f));
		return toStill();
	}
	gl.useProgram(prog);
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	const at = {};
	for (const n of ['res', 'shift', 'lamp', 'time', 'tanv', 'open', 'ready', 'cam', 'pic', 'ice']) {
		at[n] = gl.getUniformLocation(prog, n);
	}
	gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3));

	// The ice picture is the product section's own, so the walk ends on the picture the page already loaded.
	let ready = 0, readyAt = 0, stopped = false;
	img.decode().then(() => {
		if (stopped) return;
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
		gl.generateMipmap(gl.TEXTURE_2D);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		ready = 1;
	}).catch(() => {});

	// Start sharp, and give up pixels only if the frames come slowly.
	let scale = Math.min(devicePixelRatio * 1.6, 2), slow = 0, last = 0, seen = true, pending = 0;
	const lamp = { x: -.35, y: .55 }, aim = { x: -.35, y: .55 };
	let touched = false, walk = -1;
	const mix = (a, b, t) => a + (b - a) * t;
	const ease = (a, b, t) => {
		t = Math.min(1, Math.max(0, (t - a) / (b - a)));
		return t * t * (3 - 2 * t);
	};
	const TAN = .36, PIC = { x: 3.4, y: 5, z: -30, w: 26 };

	// One frame is asked for at a time, and none while the stage is off screen or the tab is hidden.
	const wake = () => {
		if (!pending && !stopped && seen && !document.hidden) pending = requestAnimationFrame(frame);
	};
	function frame(now) {
		pending = 0;
		if (stopped || !seen || document.hidden) return;
		const w = stage.clientWidth, h = stage.clientHeight, W = Math.round(w * scale), HH = Math.round(h * scale);
		if (canvas.width !== W || canvas.height !== HH) {
			canvas.width = W;
			canvas.height = HH;
			gl.viewport(0, 0, W, HH);
		}
		const box = track.getBoundingClientRect(), goal = Math.min(1, Math.max(0, -box.top / (box.height - h)));
		walk = walk < 0 ? goal : walk + (goal - walk) * Math.min(1, (last ? now - last : 1e3) / 110);
		if (!touched) {
			aim.x = -.25 + Math.sin(now / 2600) * .5;
			aim.y = .5 + Math.sin(now / 3900) * .2;
		}
		lamp.x += (aim.x - lamp.x) * .07;
		lamp.y += (aim.y - lamp.y) * .07;
		const a = w / h, wide = a > 1, reach = Math.max(wide ? 6.5 : 9, (wide ? 3.6 : 6.1) / a);
		// On a tall screen the scene is smaller, so that the word still fits once the camera is through.
		PIC.w = Math.min(26, 28.5 * 2 * TAN * a / .66);
		const from = reach / TAN, picH = PIC.w * .5556;
		// The camera ends where the picture is as wide as `design/README.md` states:
		// min(w / 0.66, max(w / 0.97, 1.8 * h / 0.97)), centred in the screen.
		const to = PIC.z + Math.max(Math.min(picH / 2 / TAN, PIC.w / 2 / (TAN * a)) * .97, PIC.w * .66 / 2 / (TAN * a));
		const go = ease(.02, .94, walk), z = mix(from, to, go);
		const near = Math.min(1, Math.max(0, (from - z) / (from - 1.5))), n2 = near * near * (3 - 2 * near);
		gl.uniform2f(at.res, W, HH);
		gl.uniform2f(at.lamp, lamp.x, lamp.y);
		gl.uniform1f(at.time, now / 1000 % 1000);
		gl.uniform1f(at.tanv, TAN);
		gl.uniform3f(at.cam, mix(wide ? -1.2 : 0, PIC.x, n2), mix(2.5, PIC.y, n2), z);
		gl.uniform2f(
			at.shift,
			mix(wide ? .44 * a + 1.2 / reach * -1 + .04 : 0, 0, n2),
			mix((wide ? .0 : .3) - 2.5 / reach, 0, n2),
		);
		gl.uniform4f(at.pic, PIC.x, PIC.y, PIC.z, PIC.w);
		gl.uniform1f(at.open, Math.min(1, Math.max(0, (3 - z) / (3 - to * .8))));
		readyAt += (ready - readyAt) * .05;
		gl.uniform1f(at.ready, readyAt);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		// The words fade as the walk starts. Faded, they take no clicks; the page's style keeps them shown while they
		// hold keyboard focus.
		const shown = Math.max(0, 1 - walk * 7);
		words.style.opacity = String(shown);
		words.style.pointerEvents = shown < .05 ? 'none' : '';
		if (last) {
			const dt = now - last;
			slow = dt > 24 ? slow + 1 : Math.max(0, slow - .5);
			if (slow > 14 && scale > .6) {
				scale *= .82;
				slow = 0;
			}
		}
		last = now;
		stage.classList.add('live');
		wake();
	}

	const still = matchMedia('(prefers-reduced-motion: reduce)');
	const onPointer = e => {
		touched = true;
		aim.x = e.clientX / innerWidth * 2 - 1;
		aim.y = 1 - e.clientY / innerHeight * 2;
	};
	const onVisible = () => {
		last = 0;
		wake();
	};
	const watch = new IntersectionObserver(es => {
		seen = es[es.length - 1].isIntersecting;
		last = 0;
		wake();
	});
	// Back to the still page, whole, for good: the words in place, the pictures shown, and nothing drawing.
	function stop() {
		if (stopped) return;
		stopped = true;
		if (pending) cancelAnimationFrame(pending);
		watch.disconnect();
		removeEventListener('pointermove', onPointer);
		document.removeEventListener('visibilitychange', onVisible);
		still.removeEventListener('change', onStill);
		toStill();
	}
	const onStill = () => still.matches && stop();
	canvas.addEventListener('webglcontextlost', stop);
	addEventListener('pointermove', onPointer, { passive: true });
	document.addEventListener('visibilitychange', onVisible);
	still.addEventListener('change', onStill);
	watch.observe(stage);
	wake();
}
