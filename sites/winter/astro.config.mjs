// @ts-check
import { readFileSync } from 'node:fs';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLlmsTxt from 'starlight-llms-txt';
import { rehypeBaseLinks } from './src/plugins/base-links.mjs';
import { rehypeScrollableTables } from './src/plugins/scrollable-tables.mjs';

const site = 'https://winter.c5xlabs.com';
// The documentation's part of the site. Its pages link to each other without it, because they are written that way
// where they are edited, and `rehypeBaseLinks` adds it.
const docs = '/docs';

const { workspace, fleet } = JSON.parse(readFileSync(new URL('./sources.json', import.meta.url), 'utf8'));

// Paths the Python CLI's documentation, and pages kept from that time, had before this layout.
const moved = {
	'getting-started': 'legacy/getting-started',
	'getting-started/quick-start': 'legacy/getting-started/quick-start',
	'getting-started/glossary': 'legacy/getting-started/glossary',
	operations: 'legacy/operations',
	'operations/feature-environments': 'legacy/operations/feature-environments',
	'operations/polyrepo-git': 'legacy/operations/polyrepo-git',
	'operations/provisioning': 'legacy/operations/provisioning',
	'operations/services': 'legacy/operations/services',
	'operations/nested-workspaces': 'legacy/operations/nested-workspaces',
	'cli-reference': 'legacy/cli-reference',
	'cli-reference/workspace-lifecycle': 'legacy/cli-reference/workspace-lifecycle',
	'cli-reference/polyrepo-sync': 'legacy/cli-reference/polyrepo-sync',
	'cli-reference/repo-ext': 'legacy/cli-reference/repo-ext',
	'cli-reference/environment-runtime': 'legacy/cli-reference/environment-runtime',
	'cli-reference/diagnostics': 'legacy/cli-reference/diagnostics',
	'cli-reference/dashboard': 'legacy/cli-reference/dashboard',
	'cli-reference/global-reference': 'legacy/cli-reference/global-reference',
	'cli-reference/config': 'legacy/cli-reference/config',
	extensions: 'legacy/extensions',
	'extensions/winter-product': 'legacy/extensions/winter-product',
	'extensions/winter-service-tmux': 'legacy/extensions/winter-service-tmux',
	'extensions/winter-service-docker': 'legacy/extensions/winter-service-docker',
	'extensions/winter-service-process-compose': 'legacy/extensions/winter-service-process-compose',
	'extensions/winter-github': 'ecosystem/winter-github',
	'related-projects': 'ecosystem',
	'related-projects/winter-nvim': 'ecosystem/winter-nvim',
	examples: 'ecosystem',
	'examples/winter-workflow': 'ecosystem/winter-workflow',
	'examples/winter-context': 'ecosystem/winter-context',
	'examples/winter-workspace': 'legacy/winter-workspace',
	'tui-plugins': 'legacy/tui-plugins',
	'tui-plugins/authoring': 'legacy/tui-plugins/authoring',
	'tui-plugins/examples': 'legacy/tui-plugins/examples',
};

/** @param {string} label @param {string} directory */
const all = (label, directory) => ({ label, collapsed: true, items: [{ autogenerate: { directory } }] });

export default defineConfig({
	site,
	// Starlight otherwise turns on prefetching, which puts a script on every page, the front page included.
	prefetch: false,
	markdown: { rehypePlugins: [[rehypeBaseLinks, { base: docs }], rehypeScrollableTables] },
	redirects: Object.fromEntries(
		Object.entries(moved).map(([from, to]) => [`${docs}/${from}`, `${docs}/${to}/`]),
	),
	integrations: [
		starlight({
			title: 'Winter',
			// The site's not-found page is `src/pages/404.astro`, in the look of the front page.
			disable404Route: true,
			// The shared look, dark only, through Starlight's own variables and components. `route-data.ts` gives every
			// page its description, `release` tag, and preview picture.
			customCss: ['./src/styles/docs.css'],
			components: {
				SiteTitle: './src/components/SiteTitle.astro',
				ThemeProvider: './src/components/ThemeProvider.astro',
				ThemeSelect: './src/components/ThemeSelect.astro',
			},
			routeMiddleware: './src/route-data.ts',
			social: [
				{ icon: 'github', label: 'GitHub', href: 'https://github.com/c5xlabs/winter' },
				{ icon: 'discord', label: 'Winter on Discord', href: 'https://discord.gg/u3g9JTy3CQ' },
			],
			plugins: [
				starlightLlmsTxt({
					projectName: 'Winter',
					description:
						'Winter is a platform of agentic development tools: the `winter` launcher, Winter Workspace, and Winter Fleet.',
					details: `These pages describe Winter Workspace ${workspace.version} and Winter Fleet ${fleet.version}. `
						+ 'Pages under `docs/legacy/` describe the retired Python CLI; do not use its commands in a current workspace.',
					customSets: [
						{ label: 'Winter', paths: ['docs/start/**', 'docs/winter/**'], description: 'the platform and its launcher' },
						{ label: 'Winter Workspace', paths: ['docs/workspace/**'], description: 'agentic development workspaces' },
						{ label: 'Winter Fleet', paths: ['docs/fleet/**'], description: 'orchestration for fleets of coding agents' },
					],
					demote: ['docs/legacy/**'],
					exclude: ['docs/legacy/**'],
				}),
			],
			sidebar: [
				{
					label: 'Start here',
					items: [
						{ label: 'What is Winter?', slug: 'docs/start' },
						{ label: 'Glossary', slug: 'docs/start/glossary' },
					],
				},
				{
					label: 'Winter',
					items: [
						{ label: 'Overview', slug: 'docs/winter' },
						{ label: 'Install', slug: 'docs/winter/install' },
						{ label: 'Choose versions', slug: 'docs/winter/versions' },
						{ label: 'Commands', slug: 'docs/winter/commands' },
						{ label: 'Configuration', slug: 'docs/winter/configuration' },
					],
				},
				{
					label: 'Winter Workspace',
					badge: { text: workspace.version, variant: 'note' },
					items: [
						{ label: 'Overview', slug: 'docs/workspace' },
						{ label: 'Quick start', slug: 'docs/workspace/quick-start' },
						{ label: 'How a workspace is laid out', slug: 'docs/workspace/layout' },
						{ label: 'Feature environments', slug: 'docs/workspace/environments' },
						{ label: 'Git across repositories', slug: 'docs/workspace/git' },
						{ label: 'Provisioning', slug: 'docs/workspace/provisioning' },
						{ label: 'Services', slug: 'docs/workspace/services' },
						{ label: 'Extensions and agents', slug: 'docs/workspace/extensions' },
						{ label: 'config.toml', slug: 'docs/workspace/configuration' },
						{ label: 'Moving from the Python CLI', slug: 'docs/workspace/migrating' },
						all('Demos', 'docs/workspace/demos'),
						all('Command reference', 'docs/workspace/reference'),
					],
				},
				{
					label: 'Winter Fleet',
					badge: { text: fleet.version, variant: 'note' },
					items: [
						{ label: 'Overview', slug: 'docs/fleet' },
						{ label: 'Quick start', slug: 'docs/fleet/quick-start' },
						{ label: 'Concepts', slug: 'docs/fleet/concepts' },
						{ label: 'Write a workflow graph', slug: 'docs/fleet/graphs' },
						{ label: 'Land work on GitHub', slug: 'docs/fleet/landing' },
						all('Using the clients', 'docs/fleet/guide'),
						all('Operating a fleet', 'docs/fleet/operate'),
						all('Reference', 'docs/fleet/reference'),
					],
				},
				{
					label: 'Ecosystem',
					collapsed: true,
					items: [
						{ label: 'Overview', slug: 'docs/ecosystem' },
						{ label: 'winter-github', slug: 'docs/ecosystem/winter-github' },
						{ label: 'winter-workflow', slug: 'docs/ecosystem/winter-workflow' },
						{ label: 'winter-context', slug: 'docs/ecosystem/winter-context' },
						{ label: 'winter-nvim', slug: 'docs/ecosystem/winter-nvim' },
						all('Conventions', 'docs/conventions'),
					],
				},
				all('Legacy Python CLI', 'docs/legacy'),
			],
		}),
	],
});
