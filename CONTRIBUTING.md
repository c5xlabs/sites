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
- **Required checks**: `Markdown`, `Build`, and `Imported pages`, enforced on pull requests. No approval is required.

### Publishing

A push to `master` or a manual run of [Publish studio](.github/workflows/publish.yml) on `master` builds and checks both
sites and publishes only the studio from `production`. Until the repository variable `HOSTING` is `ready`, the workflow
ends with a notice. Once hosting is ready, the owner can start the first run by hand.

Before enabling hosting, confirm that the `production` environment allows deployments only from `master`. Retrying the
current release is safe. If a newer release is already live, an older run stops before uploading.

The workflow waits up to five minutes for the front page to name the published commit. For the first run, the owner
records the trigger time and run SHA, confirms the run succeeded, and checks that the `release` tag at
<https://c5xlabs.com/> names that SHA within ten minutes of the push or manual start.

## Commit messages

Conventional Commits. The scope is the part changed: `studio`, `winter`, `docs` for the documentation, `look`, `design`,
or `sites` for a change to the whole repository.

## Checks

A change passes the verification methods in [context/verification/matrix.md](./context/verification/matrix.md) before it
lands. Those methods follow winter-canon's
[verifiability matrix](https://github.com/c5xlabs/winter-canon/blob/master/verifiability-matrix.md) convention, which
governs how a repository declares them.
