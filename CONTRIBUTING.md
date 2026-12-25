# Contributing

## Read first

- [context/index.md](./context/index.md): planning or making any change here
- [context/documentation.md](./context/documentation.md): changing a documentation page, which is still edited in
  another repository
- [design/README.md](./design/README.md): building or changing a designed page

## Delivery

- **Landing**: pull request, with bypass. Maintainers may push to `master` directly, which suits small corrections;
  automation and everyone else open a pull request, so their changes always pass the required checks.
- **History**: protected against force pushes and deletion. A pull request lands rebased, or as a merge commit when it
  brings in the documentation's own commits, which must stay as they are so that the next merge finds them.
- **Required checks**: `Markdown`, `Build`, `Pages`, and `Imported pages`, enforced on pull requests. No approval is
  required.

In the standalone `CI` workflow, `Pages` combines the reports when all Winter shards succeed, even if the build or front
page checks fail. `Pages` requires `Release build`, `Build`, `Publishing and page fixtures`,
`Studio and front page speed`, and every `Winter pages` shard. Retry a failed prerequisite first. If the release
artifact is replaced, rerun every shard and the studio checks against the new artifact before combining. For a transient
browser failure recorded in a successful shard, rerun that shard and its dependent jobs using the release build (kept
for one day). Rerun only `Pages` for a transient failure downloading or reading the reports (kept for 30 days). If
coverage or artifact IDs disagree, regenerate affected shard reports from the intended release build and rerun their
dependent jobs. If a required artifact has expired, rerun all jobs. For a page fault, fix the source and push a new
commit. To refresh a pull request preview, follow [Previewing a pull request](#previewing-a-pull-request) instead.

### Previewing a pull request

When `HOSTING` is `ready`, [Preview](.github/workflows/preview.yml) builds both sites for a pull request from this
repository. Each push supersedes any unfinished preview and updates the same comment after deployment. Forks get CI
checks only. Preview files expire after 30 days.

If an upload stops partway through, the addresses may show a mix of releases. Push a new commit (an empty commit works)
to replace both builds. Reruns skip deployment so an old event cannot displace a newer push. Wait for the bot comment to
show the new commit: it updates only after CloudFront finishes invalidating both folders.

To verify hosting on a pull request, open both links in the comment, follow `/docs/` on Winter, and compare each front
page's `release` tag with the commit in the comment.

### Publishing

CI builds and checks both sites on every push, whether or not hosting is ready.
[Publish sites](.github/workflows/publish.yml) runs on pushes to `master` and can also be started by hand on `master`.
Until the repository variable `HOSTING` is `ready`, a manual run only emits a notice. It runs no checks and publishes
nothing.

Before enabling hosting, confirm that the `production` environment allows deployments only from `master`. If the default
branch changes, update that rule and the workflow's push filter together.

Once hosting is ready, the workflow queues runs without cancelling the active one. A normal run builds and checks both
sites. Each merge to `master` publishes the studio from `production`. Only when the owner sets the repository variable
`WINTER_SITE` to `open` does it also publish Winter. Otherwise the summary says Winter was not published, and a request
to restore Winter fails without changing either site. After checks pass, the deployments run independently: if one
fails, the other can still finish.

For each site the first publish replaces any hand-seeded files without needing a record of them. After invalidation and
cleanup, the workflow polls the public front page and fails if the `release` tag does not name the run's commit within
five minutes.

For the first publish, the owner can start a manual run. Record the trigger time and run SHA, confirm the run succeeded,
and check that the `release` tag at <https://c5xlabs.com/> for the studio or <https://winter.c5xlabs.com/> for Winter
names that SHA within ten minutes of the push or manual start.

### Restoring an earlier release

1. In GitHub, open **Actions → Publish sites → Run workflow**. Keep `master` selected.
2. Choose the **site** to restore. Enter the earlier commit or a unique prefix in **commit** and choose **Run
   workflow**. A blank field builds and publishes `master` to all enabled sites instead. To see the available commits,
   enter `list`: the run fails without changing the site and lists releases newest first in the publish log.
3. Check the run summary. The workflow copies the saved files without rebuilding and checks the public front page. The
   next merge to `master` publishes as usual and replaces the rollback.

To verify a rollback after two publishes, record the start time, restore the first commit and confirm that the `release`
tag on the selected front page names it within ten minutes.

### Retrying a publish

- For failed checks, retry the affected job and its dependents as described in [Delivery](#delivery). Browser jobs use
  `checked-sites`; comparison uses shard reports. Do not rerun the whole Publish workflow: the release job cannot upload
  `checked-sites` twice in a run. If the release job must run again or a required artifact has expired, start a fresh
  Publish run on `master`.
- For a failed normal publish, retry the deployment job with its original `checked-sites` artifact (kept for one day).
  After expiry, start a fresh run on `master`.
- For normal publishing, retry only the current tip of `master`. After a rollback, the workflow refuses earlier publish
  runs even at that tip. To publish again, merge a new commit or deliberately start a fresh run with **commit** blank.
- Keep the publish workflow's run numbering intact. Before changing live files, every publish or restore records its run
  number in the site’s private `studio-deployment-run` or `winter-deployment-run` object. A rollback uses the saved
  release, not the `checked-sites` artifact. Retry a failed restore with the same **commit** only if no later deployment
  has started changing live files. Otherwise, start a new restore with that **commit** if you still want to replace the
  newer release.
- A recorded release can be retried only with identical files. If a rebuild differs, use the original artifact or
  publish a new commit.
- If a rebuild drops a path from an unfinished copy, the workflow removes that unrecorded copy and stops before
  uploading. Retry the job to publish the clean build.

## Commit messages

Conventional Commits. The scope is the part changed: `studio`, `winter`, `docs` for the documentation, `look`, `design`,
or `sites` for a change to the whole repository.

## Checks

A change passes the verification methods in [context/verification/matrix.md](./context/verification/matrix.md) before it
lands. Those methods follow winter-canon's
[verifiability matrix](https://github.com/c5xlabs/winter-canon/blob/master/verifiability-matrix.md) convention, which
governs how a repository declares them.
