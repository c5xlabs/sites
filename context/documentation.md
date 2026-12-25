# Documentation pages

The documentation is in `sites/winter/src/content/docs/docs/`, and served under `/docs/`.

## Where it is edited

What a page says is changed in [winter-docs](https://github.com/paul-gross/winter-docs), which publishes the
documentation until it moves to `winter.c5xlabs.com/docs/`. Here, change only its structure and look. Its changes arrive
by merging that repository, whose history this one continues:

```sh
git remote add winter-docs https://github.com/paul-gross/winter-docs.git   # once
git fetch winter-docs
git -c merge.directoryRenames=true merge winter-docs/master
```

Git follows the pages into their folder here, and new ones too, except a new top-level folder, which lands in a `src/`
at the root: move it by hand, since the build would leave it out. Keep this repository's version of a conflicting file
at the root, and keep `.github/workflows/deploy.yml` deleted. Land the result as a merge commit.

## Imported pages

Most pages are written by hand. These directories are generated from the products and must not be edited, because the
next import overwrites them:

- `workspace/reference/` and `workspace/demos/`
- `fleet/guide/`, `fleet/operate/` and `fleet/reference/`

`sites/winter/sources.json` pins the release each product is documented at, and `npm run sync` imports the pages at
those pins. It clones each product, and needs `winter` on the `PATH` for the Workspace help text. Set
`SYNC_WORKSPACE_DIR` or `SYNC_FLEET_DIR` to use a clone you already have.

## Demo pictures

A demo page shows a still of its video, linked to the demo's page in `c5xlabs/winter-workspace` at the pinned release,
where GitHub plays it, so that the page loads nothing from another host. The import fails on a demo without one, and
names what to add. For a new demo `<name>`:

1. Take a frame of its video, the address on the first line of `docs/demos/<name>.md` in `c5xlabs/winter-workspace`,
   that shows what the demo is about, such as
   `ffmpeg -ss <seconds> -i <video> -frames:v 1 -c:v libwebp -quality 85 <name>.webp`.
2. Save it as `sites/winter/src/assets/demos/<name>.webp`, at 200 KB or less.
3. Add `"<name>"` to `sites/winter/src/assets/demos/pictures.json`, with text that says what the picture shows. Write a
   typographic apostrophe (’): the build escapes a plain one twice.
4. Run `npm run sync`.

## Links

Write internal links from the documentation's own root, such as `/workspace/quick-start/`. The build adds `/docs`.

## Old addresses

From the repository root, `npm run old-addresses -- /path/to/winter-docs/dist` replaces `sites/winter/old-addresses.txt`
with the sorted page paths of a clean build of the old documentation. `/` is its home. Keep the old redirects in the
list. `npm run check:links` requires a built page under `/docs/` for every entry.

After `npm run build`, run `npm run forward-docs -- /path/to/empty-folder` to write the old site's forwarding pages,
`404.html`, and three `llms` files. The script follows redirects in `sites/winter/dist` to find the final addresses. It
uses the same Chromium checks as `sites:links` and `sites:pages` on every chain, following each hop at its actual
arrival address. A script and refresh that disagree on the destination stop generation. Install Chromium with
`npx playwright install chromium` and put `openssl` on the path. A `noscript` fallback alone leaves ordinary content at
its own address. Only a page that forwards at both widths with scripts enabled and blocked is skipped. Each forwarding
hop must lead to a directory on Winter under `/docs/` without a query or fragment. A missing destination, loop or
invalid hop on any listed path stops generation before any files are written. The command writes local files only.
