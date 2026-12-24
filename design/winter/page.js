import { start } from './scene.js';
const root = document.documentElement, $ = (s, e = document) => e.querySelector(s), all = (s, e = document) => [...e.querySelectorAll(s)];

if (root.dataset.scene === 'live') {
  const plate = new Image(), hero = $('.hero');
  plate.className = 'plate'; plate.alt = ''; plate.fetchPriority = 'high';
  const small = Math.min(innerWidth, screen.width) < 700;
  plate.onerror = () => { plate.onerror = null; plate.src = 'img/plate.webp'; };
  plate.src = small ? 'img/plate-m.avif' : 'img/plate.avif'; hero.prepend(plate);
  try {
    const scene = window.scene = await start({ canvas: $('#scene'), plate, hero });
    const idle = window.requestIdleCallback ?? (f => setTimeout(f, 300)); idle(() => scene.loadLake());
    setTimeout(() => plate.remove(), 900);
  } catch (e) { root.dataset.scene = 'still'; plate.remove(); console.info('Showing the still picture:', e.message); }
}

for (const b of all('[data-copy]')) b.addEventListener('click', async () => {
  const text = document.getElementById(b.dataset.copy).innerText;
  try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { getSelection().selectAllChildren(document.getElementById(b.dataset.copy)); b.textContent = 'Selected'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1600);
});

// One piece of work on its way: out from the queue, back once from review, and landed.
if (!matchMedia('(prefers-reduced-motion:reduce)').matches) for (const svg of all('.route')) {
  const main = $('.main', svg), loop = $('.loop', svg), chunk = $('.chunk', svg), nodes = all('.node', svg), at = JSON.parse(svg.dataset.at), say = $('.say');
  let ready = false, raf = 0, clock = 0, last = 0, M, L, stops;
  const setup = () => {
    M = main.getTotalLength(); L = loop.getTotalLength(); ready = true;
    stops = at.map(([x, y]) => { let best = 0, d = 1e9; for (let i = 0; i <= 700; i++) { const p = main.getPointAtLength(M * i / 700), e = Math.hypot(p.x - x, p.y - y); if (e < d) { d = e; best = M * i / 700; } } return best; });
    main.style.strokeDasharray = M + ' ' + M; loop.style.strokeDasharray = L + ' ' + L;
  };
  // [path, from, to, seconds, node reached, words]
  const plan = () => [[0, 0, stops[0], 1.3, 0, 'You queue a piece of work, and a runner with a free agent picks it up.'], [0, stops[0], stops[1], 1.3, 1, 'An agent builds it in an environment of its own.'], [0, stops[1], stops[2], 1.2, 2, 'The next step runs the change and checks it.'],
    [0, stops[2], stops[3], 1.2, 3, 'A fresh session reviews the code, finds a gap, and sends it back.'], [1, 0, L, 2.2, 1, 'Build picks up where it left off.'], [0, stops[1], stops[2], 1, 2, 'Verified again.'], [0, stops[2], stops[3], 1, 3, 'This time the review passes.'],
    [0, stops[3], stops[4], 1.3, 4, 'Your CI goes green, and the hub lands it.'], [0, stops[4], M, 1.6, -1, 'On to the next one.']];
  let legs;
  const REST = 1.5;
  function draw(t) {
    raf = requestAnimationFrame(draw); clock += Math.min(.05, (t - last) / 1000); last = t;
    const total = legs.reduce((s, l) => s + l[3] + REST, 0); let c = clock % total, i = 0; while (c > legs[i][3] + REST) { c -= legs[i][3] + REST; i++; }
    const [which, a, b, secs, node, words] = legs[i], k = Math.min(1, c / secs), e = k * k * (3 - 2 * k), path = which ? loop : main, len = a + (b - a) * e, p = path.getPointAtLength(len);
    const small = nodes.length && k < 1 ? 1 : .001 + Math.max(0, 1 - (c - secs) * 5);
    chunk.setAttribute('transform', 'translate(' + p.x + ',' + p.y + ') rotate(' + clock * 40 + ') scale(' + (node < 0 ? 1 - e : small) + ')'); chunk.style.opacity = 1;
    main.style.strokeDashoffset = M - (which ? stops[1] + (stops[3] - stops[1]) * (1 - e) : len); loop.style.strokeDashoffset = L - (which ? len : i > 4 ? 0 : 0); loop.style.opacity = which ? .95 : 0;
    nodes.forEach((n, j) => n.classList.toggle('on', j === node && k > .9));
    const line = k > .55 || i === 0 ? words : legs[i - 1][5]; if (say.textContent !== line) say.textContent = line;
  }
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(raf); if (!e.isIntersecting || !svg.getClientRects().length) return;
    if (!ready) { setup(); legs = plan(); } last = performance.now(); raf = requestAnimationFrame(draw);
  }, { threshold: .15 }).observe(svg);
}
