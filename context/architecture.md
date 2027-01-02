# Architecture

One npm workspace, with one lockfile. Each site builds to static files that need no server.

| Part             | Package           | Holds                                                                                           |
| ---------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| `packages/look/` | `@c5xlabs/look`   | What both sites share: fonts, marks, and the styles and components they have in common          |
| `sites/studio/`  | `@c5xlabs/studio` | `c5xlabs.com`                                                                                   |
| `sites/winter/`  | `@c5xlabs/winter` | `winter.c5xlabs.com`: designed pages in `src/pages/`, documentation in `src/content/docs/docs/` |
| `design/`        | none              | The approved designs, as standalone pages. No site imports from it                              |
| `scripts/`       | none              | Checks, production publishing, and previews of both sites                                       |

- A site depends on `@c5xlabs/look` and never on the other site. `look` depends on neither.
- What two pages of different sites both use goes in `look`; what one site uses stays in that site.
- A page sends requests only to its own site: no analytics, no third-party fonts or scripts.
- The words and links of a page work without its scripts. The account page is the exception: what it shows depends on
  who is signed in, so `src/scripts/account.js` of the studio fills it in from `/api/account`. The program that answers
  under `/api/` lives in a repository of its own, and its tests run this page in a browser. Without it the page says
  that accounts can't be reached. `src/pages/account/privacy.astro` tells what that program keeps, so the two change
  together. Under `/account/` a script has to be a file of its own, as the hosting lets none run that stands in the
  page.
- The sign-in buttons follow the rules of Google, Discord and Steam. Their pictures, in `src/providers/` of the studio,
  are those companies' own and stay unaltered.
- A designed page is built from `look`: `Page.astro` gives it its head and the look of the design it names, and
  `Header.astro` its header. `styles/tokens.css` holds every colour, the typefaces, and the measures of links, headings
  and focus, and `styles/look.css` builds on it; a page's folder defines none of them.
- Every page but a redirect carries `<meta name="release">`: the `RELEASE` environment variable of the build, or
  `development` without it.
- The documentation takes the look through Starlight, dark only: `src/styles/docs.css` sets Starlight's variables from
  `look`'s `tokens.css`, and `src/components/` overrides its site title and theme components. `src/route-data.ts` gives
  each page the `release` tag, the preview picture, and a description from its first prose paragraph if none is
  supplied. The fallback skips a paragraph starting with `See [link](…)` if the text after the link ends in a period and
  contains no earlier period, question mark or exclamation mark. A page file is never edited for its look or its head.
- The second `docs` in `src/content/docs/docs/` is the address: Starlight serves its content folder from the root of the
  site, so the folder inside it puts every documentation page under `/docs/`.

## Built addresses

`scripts/pages/addresses.mjs` models the site and preview hosts for the local server and link checks. Keep the folder
tests in `scripts/pages/pages.test.mjs` aligned with both hosts: extensionless folder requests get a same-host 301 with
a trailing slash, repeated query keys grouped and empty values written without `=`. A dotted final segment without a
slash names an object. `scripts/pages/redirects.mjs` owns forwarding classification for the page checks and link checks.
