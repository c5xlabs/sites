// Fills in the account page. `/api/account` says all there is to show, and each step answers with the same again, so
// the page keeps nothing of its own but which question is open.
const root = document.getElementById('account');
const status = document.getElementById('said');
const NAMES = { discord: 'Discord', google: 'Google', steam: 'Steam' };

/** What came of a way to a provider, or why a step was refused. */
const WORDS = {
	question: '',
	merge: '',
	joined: 'You are signed in, and your new login is added to this account.',
	added: 'The login is added. From now on you can sign in with it too.',
	sure: 'Thank you. For the next ten minutes you can change your account.',
	had: 'That login is part of this account already.',
	cancelled: 'You came back without signing in. Nothing has changed.',
	'too-late': 'That took too long, or you started it in another browser. Please try again.',
	failed: 'That did not work, and nothing has changed. Please try again in a moment.',
	blocked: 'That account is closed, so it can’t be used.',
	'not-yours': 'That login is not part of this account. Please use one from your list.',
	'also-new': 'We haven’t seen that login before either. Try the one you used last time, or make a new account.',
	young: 'That login can’t change an account yet, because it was added, or its account combined with another, less than a day ago. Please use an older one, or wait until tomorrow.',
	'only-young': 'Your other logins were added less than a day ago, so this one can’t be removed yet.',
	'too-many': 'An account can have up to 20 logins. Remove one first.',
	taken: 'That login now belongs to another account, so it was not added.',
	slow: 'There were too many requests from your connection. Please wait a minute.',
	busy: 'Your account was being changed somewhere else at the same moment. Please try again.',
	'signed-out': 'You have been signed out. Please sign in again.',
	stale: 'You signed in more than ten minutes ago. Please sign in once more.',
	gone: 'That has changed in the meantime. This is your account as it is now.',
	'last-login': 'This is the only login of your account, so it can’t be removed.',
	leaving: 'That account is about to be deleted. Sign in to it and keep it first.',
	'unknown-game': 'We don’t know the game that sent you here, or where it wants you to go back to. Please go back to the game yourself and try again.',
	offline: 'Accounts can’t be reached right now. Please try again in a moment.',
};
const words = word => Object.hasOwn(WORDS, word) ? WORDS[word] : WORDS.failed;

/** An element with its attributes, what a click does, and what is in it. Text is always put in as text. */
function make(tag, attributes = {}, ...inside) {
	const el = document.createElement(tag);
	for (const [key, value] of Object.entries(attributes)) {
		if (key === 'click') el.addEventListener('click', value);
		else if (value !== undefined) el.setAttribute(key, value);
	}
	el.append(...inside.flat().filter(part => part !== undefined));
	return el;
}
const button = (label, click, attributes = {}) => make('button', { type: 'button', click, ...attributes }, label);
const date = ms => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' }).format(ms);
const moment = ms => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' }).format(ms);
const title = login => `${NAMES[login.by]}: ${login.name || 'no name'}`;

/** What is known, and the question that is open on the page, such as `{ what: 'remove', login }`. */
let view;
let open;
/** How far the clock of this computer is ahead of the one that the account goes by. */
let skew = 0;

// A serious step may first need a way to a provider. What it was for is kept for this tab, to go on with after it.
const LATER = 'account-step';
function later(step) {
	try {
		if (step) sessionStorage.setItem(LATER, JSON.stringify(step));
		else sessionStorage.removeItem(LATER);
	} catch { /* Without it they ask for the step once more. */ }
}
function before() {
	try {
		return JSON.parse(sessionStorage.getItem(LATER)) ?? undefined;
	} catch {
		return undefined;
	}
}

async function ask(path, body) {
	const sent = body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
	let answer, said;
	try {
		answer = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...sent });
		said = await answer.json();
	} catch {
		throw new Error('offline');
	}
	// An answer without a word of the accounts' own comes from what stands before them, as while they are closed.
	if (!answer.ok) throw new Error(said.error ?? 'offline');
	if (said.now) skew = Date.now() - said.now;
	return said;
}

let busy = false;
/** Does one thing at a time, and says what came of it. */
async function act(work) {
	if (busy) return;
	busy = true;
	root.setAttribute('aria-busy', 'true');
	try {
		await work();
	} catch (e) {
		// The page may show what is no longer so: it asks again.
		if (e.message !== 'offline') view = await ask('/api/account').catch(() => view);
		if (e.message === 'signed-out') open = undefined;
		show(words(e.message));
	} finally {
		busy = false;
		root.removeAttribute('aria-busy');
	}
}
const step = (path, body, said = '') =>
	act(async () => {
		view = await ask(path, body);
		open = undefined;
		later();
		show(said);
	});
/** Goes to another address. The page stays busy until the browser has left it. */
const go = to => {
	location.assign(to);
	return new Promise(() => {});
};
const leave = (by, errand) =>
	act(async () => {
		const { to } = await ask('/api/sign-in', { by, errand });
		await go(to);
	});

// A game sends people here to sign in, and gets them back by these addresses.
const ON = '/api/oauth/on';
/** Makes an account, and goes straight on to the game if one sent them. */
const create = () =>
	act(async () => {
		view = await ask('/api/account/create', {});
		later();
		if (view.game?.ready) await go(ON);
		show('Your account is made.');
	});
const back = () => make('p', {}, make('a', { href: '/api/oauth/back' }, `Back to ${view.game.name} without signing in`));
/** What somebody who is signed in can do about the game that sent them. */
function playing() {
	const { name, ready: may } = view.game, old = view.account.logins.filter(ready);
	if (!may && !old.length) return [make('h2', {}, `${name} has to wait`), make('p', {}, `${name} wants to be sure it is you, and your logins are new. You can show it with one of them from ${first(view.account.logins)}.`), back()];
	if (!may) later({ what: 'game' });
	return [
		make('h2', {}, may ? `You came from ${name}` : `${name} wants to be sure it is you`),
		may ? make('div', { class: 'row' }, button(`Go on to ${name}`, () => act(() => go(ON)), { class: 'main' }), button('Stay here', () => step('/api/account/stay', {}))) : make('p', {}, 'Please sign in once more. You then go straight back to the game.'),
		may ? undefined : ways('again', 'Sign in', old.map(login => login.by)),
		may ? undefined : back(),
	];
}

/** The buttons of the providers. `verb` is what those with words of their own say. */
function ways(errand, verb = 'Sign in', only = view.ways) {
	return make(
		'div',
		{ class: 'ways' },
		view.ways.filter(by => only.includes(by)).map(by => {
			const el = document.getElementById(`by-${by}`).content.firstElementChild.cloneNode(true);
			const label = el.querySelector('span');
			if (label) label.textContent = `${verb} with ${NAMES[by]}`;
			el.addEventListener('click', () => leave(by, errand));
			return el;
		}),
	);
}

const signIn = () => [
	make('h1', { tabindex: '-1' }, view.game ? `Sign in to play ${view.game.name}` : 'Sign in'),
	make(
		'div',
		{},
		make(
			'section',
			{},
			make('p', {}, 'One account for all games by C5X Labs. You need no new password: sign in with Discord, Google or Steam.', view.game ? ` You then go straight back to ${view.game.name}.` : ''),
			ways('sign-in'),
			view.game ? back() : undefined,
		),
		make(
			'section',
			{},
			make('h2', {}, 'What we keep'),
			make('p', { class: 'soft' }, 'From Discord, Google or Steam we keep your name and your ID there, when you added it, and when you last signed in with it. We never see your password and don’t ask for your email address.'),
			view.game ? make('p', { class: 'soft' }, `${view.game.name} learns the number of your account and your name ${view.game.discord ? 'and ID at Discord, or your name at Steam' : 'at Discord or Steam'}, but not your name at Google.`) : undefined,
			make('p', { class: 'soft' }, make('a', { href: '/account/privacy/' }, 'More about your data')),
		),
	),
];

function question() {
	const { by, name } = view.newcomer;
	return [
		make('h1', { tabindex: '-1' }, 'Do you already have an account?'),
		make(
			'div',
			{},
			make('section', {}, make('p', {}, 'We haven’t seen this login before: ', make('b', {}, title({ by, name })), '.')),
			make(
				'section',
				{},
				make('h2', {}, 'Yes, I have one'),
				make('p', {}, 'Sign in with the login you used before. We then add the new one to the same account.'),
				ways('join'),
			),
			make(
				'section',
				{},
				make('h2', {}, 'No, I’m new'),
				make('div', { class: 'row' }, button('Make a new account', create, { class: 'main' }), button('Cancel', () => step('/api/account/forget', {}))),
			),
		),
	];
}

const sure = () => view.account.sure > Date.now() - skew;
/** Whether a login can be used for serious steps yet, and when the first of some can. */
const ready = login => login.counts <= Date.now() - skew;
const first = logins => moment(Math.min(...logins.map(login => login.counts)));
/** Opens a serious step. */
function begin(what, login) {
	open = { what, login };
	show('', 'open');
}
const close = () => {
	open = undefined;
	later();
	show('');
};

/** The way to show once more whose account it is, for the step that is open. */
function again() {
	const { logins } = view.account, old = logins.filter(ready);
	if (!old.length) {
		return [
			make('h2', { tabindex: '-1', id: 'open' }, 'Please wait a day'),
			make('p', {}, `Two accounts were combined here less than a day ago. Until ${first(logins)} no login can be added or removed, and the account can’t be combined again or deleted. This protects you in case it was somebody else.`),
			button('Close', close),
		];
	}
	later(open);
	return [
		make('h2', { tabindex: '-1', id: 'open' }, 'Please sign in once more'),
		make('p', {}, 'This changes who can use your account, so we want to be sure it is you. You then have ten minutes.'),
		ways('again', 'Sign in', old.map(login => login.by)),
		button('Cancel', close),
	];
}

function adding() {
	if (open?.what !== 'add') return [button('Add another login', () => begin('add'))];
	if (!sure()) return again();
	return [
		make('h2', { tabindex: '-1', id: 'open' }, 'Add another login'),
		make('p', {}, 'You can then sign in with any of your logins. If the new one already has an account of its own, we ask whether you want to combine the two.'),
		ways('add', 'Continue'),
		button('Cancel', close),
	];
}

function removing(login) {
	const { logins } = view.account, others = logins.filter(other => other.id !== login.id);
	// Only one that is no longer new can be left alone with the account.
	if (ready(login) && !others.some(ready)) {
		return [
			make('h2', { tabindex: '-1', id: 'open' }, `${title(login)} can’t be removed yet`),
			make('p', {}, `Your other logins are new. One of them has to be part of your account for a day first, so that nobody who gets at your device can add a login of their own and lock you out. You can remove this one from ${first(others)}.`),
			button('Close', close),
		];
	}
	if (!sure()) return again();
	return [
		make('h2', { tabindex: '-1', id: 'open' }, `Remove ${title(login)}?`),
		make('p', {}, 'You can no longer sign in to this account with it. We sign you out on all your other devices and in all games. Then sign in there again.'),
		make('div', { class: 'row' }, button('Remove it', () => step('/api/account/remove', { login: login.id }, 'The login is removed.'), { class: 'main' }), button('Keep it', close)),
	];
}

function deleting() {
	if (open?.what !== 'delete') return [button('Delete the account', () => begin('delete'))];
	if (!sure()) return again();
	return [
		make('h2', { tabindex: '-1', id: 'open' }, 'Delete the account?'),
		make('p', {}, 'We sign you out everywhere now, and delete the account and everything in it a day from now. If you change your mind, sign in again before that and keep it. After that it can’t be undone.'),
		view.account.played ? make('p', {}, 'Log out everywhere else in your games first. Afterwards, the first device that logs in again keeps your game.') : undefined,
		make('div', { class: 'row' }, button('Delete it', () => step('/api/account/delete', {}, 'Your account will be deleted in 24 hours. Until then you can sign in and keep it.'), { class: 'main' }), button('Keep it', close)),
	];
}

/** All that there is to do with an account that is to be deleted. */
const leaving = () => [
	make('h1', { tabindex: '-1' }, 'Your account is about to be deleted'),
	make(
		'div',
		{},
		make(
			'section',
			{},
			make('p', {}, `You, or somebody who was signed in as you, asked for it to be deleted. That happens on ${moment(view.account.leaves + skew)}. Until then you can keep it, with everything in it.`),
			make('div', { class: 'row' }, button('Keep my account', () => step('/api/account/keep', {}, 'Your account stays.'), { class: 'main' }), button('Sign out', () => step('/api/account/sign-out', {}, 'You are signed out.'))),
			make('p', {}, make('b', {}, 'Wasn’t this you?'), ' Then keep it, choose “Sign out everywhere”, sign in again, and remove every login that isn’t yours.'),
			view.game ? back() : undefined,
		),
	),
];

const line = (login, ...more) =>
	make(
		'li',
		{},
		make(
			'div',
			{},
			make('b', {}, title(login)),
			make('span', { class: 'soft' }, `Added ${date(login.since)}${login.here ? '. You are signed in with this one' : ''}`),
			ready(login) ? undefined : make('span', { class: 'soft' }, `Can’t change the account until ${moment(login.counts)}`),
		),
		...more,
	);

/** What changed lately about who can use the account, which every device shows for some days, in case it was not them. */
function news() {
	const what = ({ what, by, name, at }) => what === 'combined' ? `Another account was combined with this one on ${moment(at)}` : by ? `${title({ by, name })} was added on ${moment(at)}` : `A login was added on ${moment(at)}, and has been removed since`;
	return make(
		'section',
		{ id: 'news' },
		make('h2', {}, 'Recent changes'),
		make('ul', {}, view.account.news.toReversed().map(one => make('li', {}, what(one)))),
		make('p', {}, make('b', {}, 'Wasn’t this you?'), ' Then somebody else has used your account. Choose “Sign out everywhere”, sign in again, and remove every login that isn’t yours. If one can’t be removed yet, come back as soon as it can: the time is next to it.'),
	);
}

function account() {
	if (view.account.leaves) return leaving();
	const { since, logins } = view.account;
	const gone = open?.what === 'remove' && logins.find(login => login.id === open.login);
	return [
		make('div', {}, make('h1', { tabindex: '-1' }, 'Your account'), make('p', { class: 'soft' }, `Made ${date(since)}`)),
		make(
			'div',
			{},
			view.game && !open ? make('section', { id: 'game' }, playing()) : undefined,
			view.account.news.length ? news() : undefined,
			make(
				'section',
				{},
				make('h2', {}, logins.length === 1 ? 'Your login' : 'Your logins'),
				make('ul', {}, logins.map(login => line(login, logins.length > 1 ? button('Remove', () => begin('remove', login.id), { 'aria-label': `Remove ${title(login)}` }) : undefined))),
				logins.length === 1 ? make('p', { class: 'soft' }, 'This is your only login. If you lose access to it, you lose this account too. Add a second one to be safe.') : undefined,
			),
			gone ? make('section', {}, removing(gone)) : undefined,
			make('section', {}, adding()),
			make(
				'section',
				{},
				make('h2', {}, 'Signing out'),
				make('div', { class: 'row' }, button('Sign out', () => step('/api/account/sign-out', {}, 'You are signed out.')), button('Sign out everywhere', () => step('/api/account/sign-out-everywhere', {}, 'You are signed out on every device.'))),
			),
			make('section', {}, deleting()),
		),
	];
}

function merging() {
	const { here, there, other, stays, until } = view.merge;
	const side = (name, side) => make('div', {}, make('h2', {}, name), make('p', { class: 'soft' }, `Made ${date(side.since)}`), make('ul', {}, side.logins.map(login => line({ ...login, here: false, counts: 0 }))));
	return [
		make('h1', { tabindex: '-1' }, 'Combine your two accounts?'),
		make(
			'div',
			{},
			make('section', {}, make('p', {}, 'The login you chose already has an account of its own. Both accounts are yours, so you can combine them.'), make('div', { class: 'two' }, side('This account', here), side('The other account', there))),
			make(
				'section',
				{},
				make('h2', {}, 'What happens'),
				make('p', {}, `We keep the older account, which is ${stays === 'here' ? 'this one' : 'the other one'}, and add the logins of the other to it. You can then sign in with any of the ${here.logins.length + there.logins.length}.`),
				make('p', {}, `You stay signed in here. Other devices that use ${stays === 'here' ? 'the other account' : 'this account'} are signed out. If you have played the same game with both, that game will ask you which progress to keep.`),
				make('p', {}, 'For a day after that, no login can be added or removed, and the account can’t be combined again or deleted. So nobody who gets at your device can take your account away at once.'),
				make('p', {}, make('b', {}, 'This can’t be undone.')),
				make('div', { class: 'row' }, button('Combine them', () => step('/api/account/merge', { other }, 'Your two accounts are now one.'), { class: 'main' }), button('Keep both', () => step('/api/account/keep-apart', {}, 'Nothing has changed. You still have two accounts.'))),
				make('p', { class: 'soft' }, `You can decide until ${new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' }).format(until + skew)}.`),
			),
		),
	];
}

/** Shows what is known now. `to` is where the focus goes: the heading of the page, the question that was opened, or nowhere. */
function show(said = '', to = 'top') {
	status.textContent = said;
	if (!view) return;
	const now = view.merge ? merging() : view.account ? account() : view.newcomer ? question() : signIn();
	root.replaceChildren(...now);
	if (to) (to === 'open' && document.getElementById('open') || root.querySelector('h1')).focus({ preventScroll: to === 'top' && !said });
	if (to === 'top' && said) scrollTo(0, 0);
}

async function load() {
	const here = new URL(location.href), said = here.searchParams.get('said');
	if (said) history.replaceState(null, '', here.pathname);
	try {
		view = await ask('/api/account');
	} catch (e) {
		status.textContent = words(e.message);
		root.replaceChildren(make('h1', {}, 'Your account'), make('div', {}, button('Try again', () => location.reload())));
		return;
	}
	// Somebody back from showing whose account it is goes on with what they wanted.
	open = said === 'sure' && view.account ? before() : undefined;
	later();
	if (open?.what === 'game') {
		if (view.game?.ready) return act(() => go(ON));
		open = undefined;
	}
	if (said === 'merge' && !view.merge) return show(words('too-late'), '');
	show(said ? words(said) : '', open ? 'open' : '');
}

// A browser that goes back may show the page as it was left.
addEventListener('pageshow', e => {
	if (!e.persisted) return;
	busy = false;
	root.removeAttribute('aria-busy');
	load();
});
load();
