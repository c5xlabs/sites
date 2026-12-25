# sites

The C5X Labs websites: one npm workspace holding two static Astro sites and the look they share.

- Read [context/index.md](./context/index.md) before planning, building, or reviewing a change.
- This repository is public. Keep AWS account ids, bucket names, and anything from a private repository out of files,
  commits, and pull requests.
- CI builds and checks both sites on every push. Once hosting is ready, merges to `master`
  [publish the studio](./CONTRIBUTING.md#publishing) and publish Winter only when `WINTER_SITE` is `open`. The owner
  controls that variable. Keep GitHub Pages out of this repository.

| Task                                            | Read                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------ |
| Find where something lives, or where it belongs | [context/architecture.md](./context/architecture.md)               |
| Build or change a designed page                 | [design/README.md](./design/README.md)                             |
| Change, import, or merge documentation pages    | [context/documentation.md](./context/documentation.md)             |
| Verify a change                                 | [context/verification/matrix.md](./context/verification/matrix.md) |
| Land a change                                   | [CONTRIBUTING.md](./CONTRIBUTING.md)                               |
