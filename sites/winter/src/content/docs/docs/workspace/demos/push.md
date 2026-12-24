---
title: "Pushing a fix from two of eleven repositories"
editUrl: "https://github.com/c5xlabs/winter-workspace/blob/v0.1.0-rc.1/docs/demos/push.md"
---

[![A terminal: winter-workspace push beta pushes the checkout and payments APIs, and reports the other nine repositories up to date.](../../../../../assets/demos/push.webp)](https://github.com/c5xlabs/winter-workspace/blob/v0.1.0-rc.1/docs/demos/push.md)

The picture links to the demo on GitHub, which plays its video.


The fix in `beta` changes the checkout and payments APIs. The payments change is committed, but checkout still has a
modified file. `winter workspace status beta` shows both, so we catch it before pushing.

After committing checkout, we run `winter workspace push beta`. It pushes the two repositories that have commits, each
to the branch its worktree tracks, and lists the other nine as up to date. It doesn't create empty branches for them.
The video ends by checking both branches on the remotes.

The repositories don't have to agree on a main branch. Each one can set its own `main_branch` in the workspace
configuration, so one can use `main`, another `master`, and a third `dev`. On the first push of a feature, as in the
video, Winter compares each worktree with that repository's main branch to see whether there is anything to send. You
don't need to remember which repository uses which, and neither does your agent.

Each repository gets its own line in the result, and the command exits with an error if any push fails. Add `--json` and
a script or an agent can read the same result without parsing a table.
