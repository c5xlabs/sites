# Verifying the sites

The verification methods for a change to this repository.

## Commands

Run from the repository root, after `npm install`.

| Method                  | Command                                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sites:markdown-format` | `npx --yes dprint@0.55.2 check`                                                                                                                            |
| `sites:markdown-lint`   | `uvx rumdl@0.2.54 check .`                                                                                                                                 |
| `sites:links`           | `npm run build && npm run check:links`                                                                                                                     |
| `sites:publish-test`    | `npm run test:publish`                                                                                                                                     |
| `sites:forwarding-test` | `npm run build && npm run test:forwarding`                                                                                                                 |
| `sites:imported-pages`  | `npm run sync && git add --all && git diff --cached --exit-code --stat`                                                                                    |
| `sites:pages`           | `npm run build && npm run check:pages -- sites/studio/dist https://c5xlabs.com`, and `npm run check:pages -- sites/winter/dist https://winter.c5xlabs.com` |
| `sites:speed`           | `npm run build && npm run check:speed -- sites/studio/dist`, and `npm run check:speed -- sites/winter/dist`                                                |
| `sites:pages-test`      | `npm run test:pages`                                                                                                                                       |

[CI](../../.github/workflows/ci.yml) runs them all on every push and pull request, checking every page of both sites,
including Winter's documentation. Only the two front pages have a speed limit. Change a tool version in both files.

- For the ten-minute CI budget, inspect the first attempt of the standalone `CI` push run for the exact commit. Use
  `gh run view RUN_ID --json headSha,event,attempt,createdAt,updatedAt,conclusion`. Require the expected SHA, `push`,
  attempt 1 and success. From `createdAt` to completion (`updatedAt`) must be at most 600 seconds, including queue time.
  A rerun does not establish this result.
- The markdown checks cover every `.md` file written here, and skip the generated pages and `.mdx`, which the formatter
  does not own. `npx --yes dprint@0.55.2 fmt` applies the format, and `uvx rumdl@0.2.54 check . --fix` the lint fixes it
  can.
- `sites:links` builds both sites and checks internal links in the parsed HTML with scripts enabled and blocked. It
  resolves each link against that mode’s base and checks fragments against the destination HTML in the same mode. For
  immediate refresh chains, it checks the final URL’s fragment against the final page. It fails on any unresolved link
  or anchor and on any picture, video, script, style, or font a page loads from another host, naming the page. It does
  not follow links to another site. For each non-redirect it requires a `release` tag matching `RELEASE` (or
  `development` without it), a title, a description and a preview picture on the site. Each non-redirect must name its
  own canonical URL except `404.html`, which must have none. Run both commands with the same `RELEASE` to check a given
  commit.
- For every immediate refresh chain, `sites:links` and the old-address generator use the same Chromium probes as
  `sites:pages`. Both widths must forward with scripts on and off. These probes need `tool:chromium` and `openssl`.
- The page, speed, and page-test checks need `tool:chromium`. Each check takes the site to check: its built directory,
  and for `sites:pages` its address, then optionally the pages to check, as files of the directory.
- `sites:pages` reports the number checked, which must equal the number of HTML files built for a full run. An immediate
  redirect counts once. At both 390 and 1440 pixels, with scripts enabled and blocked, Chromium follows main-frame
  navigation to the exact arrival URL and checks that the destination stays there through load and three more seconds. A
  loop, a missing page or another navigation during that window fails the check. Reaching a URL with a fragment does not
  verify the anchor; run `sites:links` for that. A non-redirect fails if it tries to navigate its main frame away during
  inspection. The destination gets its own viewport checks in the full run. CI records the HTML paths of both sites
  before upload and compares each site's coverage against that inventory. It splits Winter by file, checks that every
  report names the uploaded artifact and covers its non-redirects once at each width, and compares both document and
  Open Graph titles and descriptions across the whole site separately at each width with scripts enabled and blocked.
  Missing Open Graph text falls back to the document text. The check opens each non-redirect in Chromium, dark, at 390
  pixels wide on a dense phone screen and at 1440, and fails on any WCAG 2.2 A or AA violation axe finds with scripts
  enabled (axe does not audit `noscript` content); a missing title or description, or one another page has; a preview
  picture that is not on the site's address or that Chromium cannot load and decode (five seconds for decoding); a
  request to another host during load and scrolling with scripts on or blocked, or during three more seconds with
  scripts on; an attempt to register a service worker (blocked because its requests escape the page audit); and a word
  or link that is hidden, transparent, or missing with scripts blocked but seen with them. It does not see a request
  made later or as the page closes, words a script moves on screen, or words in an element marked `data-scripted` for
  intentional script-only controls. Each failure names the page, the rule and, for a viewport check, the width.
- `sites:speed` runs Lighthouse three times on the front page as its mid-range phone, with throttling applied as the
  page loads, and fails when the median largest contentful paint is over 2.5 s.
- `sites:pages-test` exercises representative faults including contrast, missing alt text, duplicate previews, off-site
  requests, script-only words and broken forwarding links. It checks that a nested documentation page with no
  description is named with its rule at both widths, and that the combined CLI reports a delayed navigation and the
  original page's missing alt text. It also tests front-page speed with and without a three-second picture delay.
- The publish test requires Python 3 for a stand-in `aws` command. In preview mode it checks both PR folders,
  revalidation, paginated cleanup, and waiting for invalidation, including a failed wait. With hosting ready, a merge to
  `master` publishes the studio and, only when `WINTER_SITE` is `open`, Winter. The test expects no Winter calls when
  closed. For each site it checks the destination, upload order, headers (including binary search files), removal of
  seeded files and rollback. It checks that a failed upload stops before deletion, and that cleanup keeps the newest 20
  recorded releases and the live one even when the next publish must finish an interrupted deletion. It checks that the
  front page request follows cleanup and exercises retries and the timeout without contacting the site. In a local Git
  history it retries a partial publish, publishes a successor and verifies that rerunning the older commit cannot
  overwrite it. A changed build must never mix old and new assets or rewrite a recorded copy. Without a build, restore
  by commit or unique prefix must preserve upload order, headers and saved copies. Unknown, incomplete and ambiguous
  targets must fail before any write and list available releases newest first.
- The link check also requires every [old address](../documentation.md#old-addresses) under `/docs/`. The forwarding
  test removes one from a fixture built from the address list and checks the diagnostic. It also gives both gates and
  the generator the same script and `noscript` forwarder and checks that all four generated links point directly to the
  final page. It rejects a script that disagrees with a refresh and a chain that stops only on the incoming query. On
  the full build, with `tool:chromium` it opens pages under `/winter-docs/` with scripts on and off, checking direct
  destinations, query and section with scripts, and the not-found link. It answers destination requests locally.
- The imported-pages check stages the working tree, so run it on a clean one. It needs network access and `winter` on
  the `PATH`, and fails when a generated page was edited by hand or a pin moved without an import.

## Manual testing

### Pull request preview (`sites:preview-manual`)

This is the `sites:manual` exercise cited by sites#7. For automated coverage, `sites:publish-test` changes the PR head
during upload and before a delayed writer starts. Expect the former to stop before pages and the latter to make no AWS
calls. Preview requires all reusable CI jobs on the PR head, including forwarding on the release build. A failed check
must leave both deployment and comment skipped.

With hosting applied and connected, the owner follows
[Previewing a pull request](../../CONTRIBUTING.md#previewing-a-pull-request) on a same-repository pull request. During
an upload, rerun an older run and confirm it does not cancel the upload. After the comment updates, rerun the older run
again and confirm neither the comment nor the served release changes.

### First publish of each site (`sites-infra:manual`)

The owner follows [Publishing](../../CONTRIBUTING.md#publishing) to verify the public release tag and elapsed time.

### Single-site rollback (`sites:manual`)

After two successful publishes of the selected site, record the other site’s public release tag. The owner follows
[Restoring an earlier release](../../CONTRIBUTING.md#restoring-an-earlier-release) and checks the first commit is public
within ten minutes. Confirm the other site still serves its previous release.

### Old addresses (`sites:manual`)

In a fresh clone of [winter-docs](https://github.com/paul-gross/winter-docs) on its default branch, run
`npm ci && npm run build`. Record `git rev-parse HEAD` in the pull request. From this repository, run
`npm run old-addresses -- /path/to/winter-docs/dist` and `git diff --exit-code -- sites/winter/old-addresses.txt`.
Expect no difference: every `index.html` including redirects, once in path order, without `404.html`.

### Reading a page (`sites:manual`)

Owed after changing a page, its design, or a site's configuration. In the site `tool:dev-server` serves, open each
changed page at 390 and 1440 pixels wide, with scripts on and off, and with reduced motion requested. A pass shows its
words, links, and pictures as intended each time; a designed page matches the pictures in its `design/` folder.

For documentation search, run `npm run build` then `npm run preview --workspace @c5xlabs/winter` so Pagefind has an
index. At both widths on `/docs/`, use Ctrl+K (Command+K on Mac), type `symlinks`, Tab to a result and press Enter. The
destination must contain the word in its text even though it is absent from the page title.

**Gap**: no command checks how a chat or social site renders a link preview, only that its parts are there.

## Tools

`tool:chromium` — `npx playwright install chromium` installs the browser for the forwarding test and the page checks.
`sites:speed` needs the full browser, not only `--only-shell`. The page checks need `openssl` on the path for an
in-memory HTTPS certificate. Chromium resolves the published host to the local build so scripts see the published origin
and the browser follows folder redirects itself.

`tool:dev-server` — `npm run dev:studio` or `npm run dev:winter` serves a site locally and reloads on a change.

`tool:design` — `npx --yes serve design/studio`, or `design/winter`, opens an approved design as it was approved.
