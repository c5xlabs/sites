# Architecture

One npm workspace, with one lockfile. Each site builds to static files that need no server.

| Part             | Package           | Holds                                                                                           |
| ---------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| `packages/look/` | `@c5xlabs/look`   | What both sites share: fonts, marks, and the styles and components they have in common          |
| `sites/studio/`  | `@c5xlabs/studio` | `c5xlabs.com`                                                                                   |
| `sites/winter/`  | `@c5xlabs/winter` | `winter.c5xlabs.com`: designed pages in `src/pages/`, documentation in `src/content/docs/docs/` |
| `design/`        | none              | The approved designs, as standalone pages. No site imports from it                              |
| `scripts/`       | none              | Checks that run over a built site                                                               |

- A site depends on `@c5xlabs/look` and never on the other site. `look` depends on neither.
- What two pages of different sites both use goes in `look`; what one site uses stays in that site.
- A page sends requests only to its own site: no analytics, no third-party fonts or scripts.
- The words and links of a page work without its scripts.
- The second `docs` in `src/content/docs/docs/` is the address: Starlight serves its content folder from the root of the
  site, so the folder inside it puts every documentation page under `/docs/`.
