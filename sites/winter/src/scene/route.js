// Moves one piece of work along the front page's workflow diagram, as in `design/winter/page.js`: out from the queue,
// back once from review, and landed, with the line under the diagram following it. It moves only while its diagram is
// on screen, and not at all for a visitor who asks for reduced motion, who gets the still diagram and its words.
//
// It also shows the "Pause movement" button, which stops and resumes both the diagram and the live scene, since each
// moves by itself for longer than five seconds. Without movement the button stays hidden.
import { ready } from './boot.js';

const REST = 1.5;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const button = document.querySelector('.pause');
const say = document.querySelector('.say');
const routes = [];
let paused = false;

function route(svg) {
	const main = svg.querySelector('.lit.main'), loop = svg.querySelector('.lit.loop'), chunk = svg.querySelector('.chunk');
	const nodes = [...svg.querySelectorAll('.node')], at = JSON.parse(svg.dataset.at);
	let legs, back, M, L, raf = 0, clock = 0, last = 0, seen = false;

	// The lengths along the route nearest each step, and the legs between them: [path, from, to, seconds, step, words].
	function setup() {
		M = main.getTotalLength();
		L = loop.getTotalLength();
		const stops = at.map(([x, y]) => {
			let best = 0, d = Infinity;
			for (let i = 0; i <= 700; i++) {
				const p = main.getPointAtLength(M * i / 700), e = Math.hypot(p.x - x, p.y - y);
				if (e < d) [d, best] = [e, M * i / 700];
			}
			return best;
		});
		main.style.strokeDasharray = `${M} ${M}`;
		loop.style.strokeDasharray = `${L} ${L}`;
		legs = [
			[0, 0, stops[0], 1.3, 0, 'You queue a piece of work, and a runner with a free agent picks it up.'],
			[0, stops[0], stops[1], 1.3, 1, 'An agent builds it in an environment of its own.'],
			[0, stops[1], stops[2], 1.2, 2, 'The next step runs the change and checks it.'],
			[0, stops[2], stops[3], 1.2, 3, 'A fresh session reviews the code, finds a gap, and sends it back.'],
			[1, 0, L, 2.2, 1, 'Build picks up where it left off.'],
			[0, stops[1], stops[2], 1, 2, 'Verified again.'],
			[0, stops[2], stops[3], 1, 3, 'This time the review passes.'],
			[0, stops[3], stops[4], 1.3, 4, 'Your CI goes green, and the hub lands it.'],
			[0, stops[4], M, 1.6, -1, 'On to the next one.'],
		];
		back = [stops[1], stops[3]];
		svg.classList.add('moving');
	}

	function draw(t) {
		raf = requestAnimationFrame(draw);
		clock += Math.min(0.05, (t - last) / 1000);
		last = t;
		const total = legs.reduce((s, l) => s + l[3] + REST, 0);
		let c = clock % total, i = 0;
		while (c > legs[i][3] + REST) c -= legs[i++][3] + REST;
		const [which, a, b, secs, node, words] = legs[i];
		const k = Math.min(1, c / secs), e = k * k * (3 - 2 * k), len = a + (b - a) * e;
		const p = (which ? loop : main).getPointAtLength(len);
		const scale = node < 0 ? 1 - e : k < 1 ? 1 : 0.001 + Math.max(0, 1 - (c - secs) * 5);
		chunk.setAttribute('transform', `translate(${p.x},${p.y}) rotate(${clock * 40}) scale(${scale})`);
		chunk.style.opacity = 1;
		const [from, to] = back;
		main.style.strokeDashoffset = M - (which ? from + (to - from) * (1 - e) : len);
		loop.style.strokeDashoffset = L - (which ? len : 0);
		loop.style.opacity = which ? 0.95 : 0;
		nodes.forEach((n, j) => n.classList.toggle('on', j === node && k > 0.9));
		const line = k > 0.55 || i === 0 ? words : legs[i - 1][5];
		if (say.textContent !== line) say.textContent = line;
	}

	// Runs while this diagram is shown, on screen, and not paused.
	function update() {
		cancelAnimationFrame(raf);
		if (!seen || paused || !svg.getClientRects().length) return;
		if (!legs) setup();
		last = performance.now();
		raf = requestAnimationFrame(draw);
	}

	new IntersectionObserver(([entry]) => {
		seen = entry.isIntersecting;
		update();
	}, { threshold: 0.15 }).observe(svg);
	return update;
}

function setPaused(value) {
	paused = value;
	button.textContent = paused ? 'Resume movement' : 'Pause movement';
	routes.forEach(update => update());
	if (paused) window.winterScene?.pause();
	else window.winterScene?.resume();
}

if (!reduce.matches && button && say) {
	for (const svg of document.querySelectorAll('.route')) routes.push(route(svg));
	button.addEventListener('click', () => setPaused(!paused));
	button.hidden = false;
	// A scene that starts after the visitor paused starts paused.
	ready.then(scene => {
		if (paused) scene?.pause();
	});
}
