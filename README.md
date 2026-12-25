# ❄️ sites

The source of the C5X Labs websites: the studio's own page at `c5xlabs.com`, and `winter.c5xlabs.com`, the front page
and documentation of [Winter](https://github.com/c5xlabs/winter).

Every push builds and checks both sites. Once hosting is ready, merges to `master`
[publish the studio](./CONTRIBUTING.md#publishing) to <https://c5xlabs.com/>. They also publish Winter to
<https://winter.c5xlabs.com/> when the repository variable `WINTER_SITE` is `open`. Until then, read the documentation
at <https://paul-gross.github.io/winter-docs/>.

## 🚀 Getting started

Requires Node 22+ (see `engines` in `package.json`).

```sh
npm install          # install the dependencies of both sites
npm run dev:studio   # serve the studio page at http://localhost:4322/
npm run dev:winter   # serve Winter's site at http://localhost:4321/, its documentation at /docs/
npm run build        # build both sites, each into its own dist/
```

Both sites are built with [Astro](https://astro.build/), and the documentation with
[Starlight](https://starlight.astro.build/).

## Contributing

sites is built by its maintainers and the agents they run. Ideas and suggestions are very welcome.
[CONTRIBUTING.md](./CONTRIBUTING.md) says how a change lands here.

## License

The code is source-available under the Functional Source License 1.1 (FSL-1.1-ALv2), like the other Winter repositories.
Each version converts to Apache License 2.0 two years after it is made available.

The words, the designs, and the logo are not part of that: all rights are reserved. [LICENSE](./LICENSE) says exactly
what falls on each side.

Documentation copied from other Winter repositories keeps the license it has there. The fonts in `packages/look/fonts/`
and `design/` are under the SIL Open Font License 1.1, whose text is beside them.
