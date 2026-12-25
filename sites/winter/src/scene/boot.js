// Starts the live scene behind the front page's opening, where the head script found WebGL 2 and no wish for reduced
// motion and set `data-scene="live"` on the page. Without it, or when starting fails or the context is lost, the page
// stays or becomes the still one. Once the scene has drawn over the still picture, it sets `data-scene="running"`,
// which hides that picture.
//
// Later page code reaches the scene through `ready`, imported from this module, or `window.winterScene`: the running
// scene with `pause()`, `resume()`, and `paused`, or null when the page is still.
import behind from '../images/behind.webp?url';
import lakePhone from '../images/lake-m.webp?url';
import lake from '../images/lake.webp?url';
import maps from '../images/maps.webp?url';
import plateAvif from '../images/plate.avif?url';
import plateAvifPhone from '../images/plate-m.avif?url';
import plateWebp from '../images/plate.webp?url';
import { start } from './scene.js';

const root = document.documentElement;

function still(plate) {
	root.dataset.scene = 'still';
	document.getElementById('scene')?.style.setProperty('display', 'none');
	plate?.remove();
}

async function boot() {
	if (root.dataset.scene !== 'live') return null;
	const canvas = document.getElementById('scene'), hero = document.querySelector('.hero');
	// The picture the still page shows, laid over the canvas until it has drawn the same view.
	const plate = new Image();
	plate.className = 'plate';
	plate.alt = '';
	plate.fetchPriority = 'high';
	plate.onerror = () => {
		plate.onerror = null;
		plate.src = plateWebp;
	};
	plate.src = Math.min(innerWidth, screen.width) < 700 ? plateAvifPhone : plateAvif;
	hero.prepend(plate);
	canvas.addEventListener('webglcontextlost', () => {
		still(plate);
		window.winterScene = null;
	});
	try {
		const scene = await start({ canvas, plate, hero, images: { maps, behind, lake, lakePhone } });
		(window.requestIdleCallback ?? (f => setTimeout(f, 300)))(() => scene.loadLake());
		setTimeout(() => {
			plate.remove();
			if (root.dataset.scene === 'live') root.dataset.scene = 'running';
		}, 900);
		return scene;
	} catch (e) {
		still(plate);
		console.info('Showing the still picture:', e.message);
		return null;
	}
}

export const ready = boot();
ready.then(scene => {
	window.winterScene = root.dataset.scene === 'still' ? null : scene;
});
