// Fills in the account page. `/api/account` says all there is to show, and each step answers with the same again, so
// the page keeps nothing of its own but which question is open.
const root = document.getElementById('account');
const status = document.getElementById('said');
const NAMES = { discord: 'Discord', google: 'Google', steam: 'Steam' };

/** What came of a way to a provider, or why a step was refused. */
const WORDS = {
	question: '',
	merge: '',
	joined: 'You are signed in, and the new login is added to your account.',
	added: 'The login is added to your account.',
	sure: 'Thank you. For the next ten minutes you can change your account.',
	had: 'That login leads to this account already.',
	cancelled: 'You came back without signing in. Nothing has changed.',
	'too-late': 'That took too long, or it was begun in another browser. Please try again.',
	failed: 'That did not work, and nothing has changed. Please try again in a moment.',
	blocked: 'That account is closed, so it can’t be used.',
	'not-yours': 'That login does not lead to this account. Please use one that does.',
	'also-new': 'That login is new here too, so it does not lead to an account. Try the one you used before, or make a new account.',
	young: 'The login you used was added less than a day ago. To change an account you need one that has been there for longer.',
	'too-many': 'An account can have 20 logins, and this one has them all. Remove one first.',
	taken: 'The new login leads to another account by now, so it was not added.',
	slow: 'There were too many requests from your connection. Please wait a minute.',
	busy: 'Something else changed the account at the same moment. Please try again.',
	'signed-out': 'You are not signed in any more.',
	stale: 'That was more than ten minutes ago. Please sign in once more.',
	gone: 'That is not there any more. This is how things are now.',
	'last-login': 'This is the only login of your account, so it can’t be removed.',
	offline: 'Accounts can’t be reached right now. Please try again in a moment.',
};
const words = word => WORDS[word] ?? WORDS.failed;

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
	if (!answer.ok) throw new Error(said.error ?? 'failed');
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
const leave = (by, errand) =>
	act(async () => {
		const { to } = await ask('/api/sign-in', { by, errand });
		location.assign(to);
		// The page stays busy until the browser has left it.
		await new Promise(() => {});
	});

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
	make('h1', { tabindex: '-1' }, 'Sign in'),
	make(
		'div',
		{},
		make(
			'section',
			{},
			make('p', {}, 'One account for the games of C5X Labs. There is no password for it: you sign in with an account that you have elsewhere.'),
			ways('sign-in'),
		),
		make(
			'section',
			{},
			make('h2', {}, 'What we keep'),
			make('p', { class: 'soft' }, 'Your number and your name there, and when you added it and last used it. We don’t ask for your email address, and keep nothing else that we are told.'),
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
			make('section', {}, make('p', {}, 'You came with a login that is new here: ', make('b', {}, title({ by, name })), '.')),
			make(
				'section',
				{},
				make('h2', {}, 'Yes, with another login'),
				make('p', {}, 'Sign in with the one you used before. The new one is then added to your account.'),
				ways('join'),
			),
			make(
				'section',
				{},
				make('h2', {}, 'No, I am new'),
				make('div', { class: 'row' }, button('Make a new account', () => step('/api/account/create', {}, 'Your account is made.'), { class: 'main' }), button('Cancel', () => step('/api/account/forget', {}))),
			),
		),
	];
}

const sure = () => view.account.sure > Date.now() - skew;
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
	const old = view.account.logins.filter(login => login.counts <= Date.now() - skew);
	later(open);
	return [
		make('h2', { tabindex: '-1', id: 'open' }, 'Please sign in once more'),
		make('p', {}, 'This changes who can use your account, so it takes a login from the last ten minutes.'),
		ways('again', 'Sign in', old.map(login => login.by)),
		button('Cancel', close),
	];
}

function adding() {
	if (open?.what !== 'add') return [button('Add another login', () => begin('add'))];
	if (!sure()) return again();
	return [
		make('h2', { tabindex: '-1', id: 'open' }, 'Add another login'),
		make('p', {}, 'Afterwards you can sign in with either. If it leads to another account already, you are asked what should become of the two.'),
		ways('add', 'Continue'),
		button('Cancel', close),
	];
}

function removing(login) {
	if (!sure()) return again();
	return [
		make('h2', { tabindex: '-1', id: 'open' }, `Remove ${title(login)}?`),
		make('p', {}, 'You can’t sign in to this account with it any more, and wherever you are signed in with it you are signed out.'),
		make('div', { class: 'row' }, button('Remove it', () => step('/api/account/remove', { login: login.id }, 'The login is removed.'), { class: 'main' }), button('Keep it', close)),
	];
}

function deleting() {
	if (open?.what !== 'delete') return [button('Delete the account', () => begin('delete'))];
	if (!sure()) return again();
	return [
		make('h2', { tabindex: '-1', id: 'open' }, 'Delete the account?'),
		make('p', {}, 'The account and all of its logins are removed, and you are signed out everywhere. This can’t be undone.'),
		make('div', { class: 'row' }, button('Delete it for good', () => step('/api/account/delete', {}, 'The account is deleted.'), { class: 'main' }), button('Keep it', close)),
	];
}

const line = (login, ...more) =>
	make(
		'li',
		{},
		make(
			'div',
			{},
			make('b', {}, title(login)),
			make('span', { class: 'soft' }, `Since ${date(login.since)}${login.here ? ', used here now' : ''}`),
			login.counts > Date.now() - skew ? make('span', { class: 'soft' }, `Can change the account from ${moment(login.counts)}`) : undefined,
		),
		...more,
	);

function account() {
	const { since, logins } = view.account;
	const gone = open?.what === 'remove' && logins.find(login => login.id === open.login);
	return [
		make('div', {}, make('h1', { tabindex: '-1' }, 'Your account'), make('p', { class: 'soft' }, `Since ${date(since)}`)),
		make(
			'div',
			{},
			make(
				'section',
				{},
				make('h2', {}, logins.length === 1 ? 'Your login' : 'Your logins'),
				make('ul', {}, logins.map(login => line(login, logins.length > 1 ? button('Remove', () => begin('remove', login.id), { 'aria-label': `Remove ${title(login)}` }) : undefined))),
				logins.length === 1 ? make('p', { class: 'soft' }, 'If you can’t get into it any more, you can’t get into this account either. With a second login you still can.') : undefined,
			),
			gone ? make('section', {}, removing(gone)) : undefined,
			make('section', {}, adding()),
			make(
				'section',
				{},
				make('h2', {}, 'Leave'),
				make('div', { class: 'row' }, button('Sign out', () => step('/api/account/sign-out', {}, 'You are signed out.')), button('Sign out everywhere', () => step('/api/account/sign-out-everywhere', {}, 'You are signed out on every device.'))),
			),
			make('section', {}, deleting()),
		),
	];
}

function merging() {
	const { here, there, other, stays, until } = view.merge;
	const side = (name, side) => make('div', {}, make('h2', {}, name), make('p', { class: 'soft' }, `Since ${date(side.since)}`), make('ul', {}, side.logins.map(login => line({ ...login, here: false, counts: 0 }))));
	return [
		make('h1', { tabindex: '-1' }, 'Make two accounts one?'),
		make(
			'div',
			{},
			make('section', {}, make('p', {}, 'The login you chose leads to another account already. Both are yours, so they can become one.'), make('div', { class: 'two' }, side('This account', here), side('The other account', there))),
			make(
				'section',
				{},
				make('h2', {}, 'What happens'),
				make('p', {}, `One account is left, with all ${here.logins.length + there.logins.length} logins. It is ${stays === 'here' ? 'this one' : 'the other one'}, as the older of the two.`),
				make('p', {}, `Wherever you are signed in to ${stays === 'here' ? 'the other one' : 'this one'} you are signed out, but not here. If you have played the same game with both, that game asks you what to keep.`),
				make('p', {}, make('b', {}, 'This can’t be undone.')),
				make('div', { class: 'row' }, button('Make them one account', () => step('/api/account/merge', { other }, 'The two are one account now.'), { class: 'main' }), button('Keep them apart', () => step('/api/account/keep-apart', {}, 'The two accounts stay as they are.'))),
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
