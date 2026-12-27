# Documentation pages

The documentation is in `sites/winter/src/content/docs/docs/`, and served under `/docs/`.

## Where it is edited

The documentation is edited here, both what a page says and its structure and look. This repository continues the
history of [winter-docs](https://github.com/paul-gross/winter-docs), which is closed to changes and only forwards its
old addresses here.

## Imported pages

Most pages are written by hand. These directories are generated from the products and must not be edited, because the
next import overwrites them:

- `workspace/reference/` and `workspace/demos/`
- `fleet/guide/`, `fleet/operate/` and `fleet/reference/`

`sites/winter/sources.json` pins the release each product is documented at, and `npm run sync` imports the pages at
those pins. It clones each product, and needs `winter` on the `PATH` for the Workspace help text. Set
`SYNC_WORKSPACE_DIR` or `SYNC_FLEET_DIR` to use a clone you already have.

## Documenting a release

Publishing the documentation is the last step of every stable release of Winter, Winter Workspace, or Winter Fleet. A
release is not finished before its documentation is live. Whoever makes the release does this the same day. A candidate
changes nothing here, and neither does a patch to a line older than the one documented.

1. For Winter Workspace or Winter Fleet, set the product's `ref` and `version` in `sites/winter/sources.json` to the
   release and run `npm run sync`. Winter itself has no pin, because its pages are all written by hand.
2. Read the release notes from the version documented until now up to the new one. Correct every hand-written page they
   make wrong, and write what a new feature needs. A page can be out of date without naming a version.
3. Search the hand-written pages and the front page for the old version (`git grep -nF '<old version>' -- sites/winter`)
   and correct what should name the new one. Pages under `legacy/` keep theirs.
4. Pass the checks in the [verification matrix](./verification/matrix.md), then land it as
   [CONTRIBUTING.md](../CONTRIBUTING.md#delivery) says. The merge publishes the site.
5. Open the changed pages at <https://winter.c5xlabs.com/docs/> and confirm that they describe the new release.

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
with the sorted page paths of a clean build of the old documentation, made as
[Old addresses](./verification/matrix.md#old-addresses-sitesmanual) says. `/` is its home. Keep the old redirects in the
list. `npm run check:links` requires a built page under `/docs/` for every entry.
