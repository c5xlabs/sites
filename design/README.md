# Approved designs

The owner approved each of these as a page: its look, its movement, and its words. Each folder opens on its own through
any static file server, and `shots/` shows it at desktop and phone sizes.

| Folder               | Design    | Page                                   |
| -------------------- | --------- | -------------------------------------- |
| [studio/](./studio/) | Gate      | `c5xlabs.com`                          |
| [winter/](./winter/) | Headlight | The front page of `winter.c5xlabs.com` |

A design is the reference a page is built to, so it isn't edited, and no site imports from it. When you build one:

- Keep the words as they are. Only an address changes, when what it leads to has moved.
- Put what both pages use in `packages/look/`: the typeface, the colours, the focus outline, the marks.
- Keep the still version whole. Without WebGL, without scripts, or with reduced motion, each page is still pictures with
  all of its words and links.

## Gate leads into Headlight

![Six frames in order: the C5X Labs mark standing as a gate, the camera walking through it, the word Winter in ice beyond it, and Winter's front page with the same word in the same place.](./studio-to-winter.webp)

The visitor walks through the mark and arrives at the word "Winter" in ice, under a heading. Winter's front page opens
on the same picture under the same heading, so following the link between them looks like nothing moved. Three things
keep it so, and a change to one page's must be made in the other's:

- **The picture**: centred in the first screen. For a viewport `w` wide and `h` high, its width is
  `min(w / 0.66, max(w / 0.97, 1.8 * h / 0.97))`, and its height is that width divided by 1.8. `studio/gate.js` gets
  there by placing the camera; `winter/index.html` states it as `--w`.
- **The heading**: the same words, size, weight, line length, and distance from the top and left.
- **The bottom row**: text on the left and the gold link on the right, the same distance from the edges.
