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

## Links

Write internal links from the documentation's own root, such as `/workspace/quick-start/`. The build adds `/docs`.
