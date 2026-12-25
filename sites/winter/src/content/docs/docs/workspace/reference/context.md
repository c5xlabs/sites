---
title: "winter workspace context"
description: "The context command"
editUrl: "https://github.com/c5xlabs/winter-workspace/blob/v0.1.0/crates/core/topics/context.md"
sidebar:
  label: "context"
---

Type `winter workspace` where this page says `winter-workspace`, which is the program it runs.

`%program% context` prints the root of this version's guidance, and `%program% context <TOPIC>` prints one
topic; `%program% context topics` lists every topic with its title. A TOPIC is an id matched exactly, as in
`env/index`; an id that no topic holds ends the command with an error and prints nothing on stdout. The command reads no
workspace and no file, so it runs the same in any directory.

Commands in the guidance, help, and messages name the program as it was invoked: the launcher sets
`WINTER_INVOKED_AS`, as in `winter workspace`, and without it they name the `winter-workspace` executable. Only that
text follows the name: what a command passes through, such as exported values, diffs, and a child's output, is
written as it is.

With `--json` the topic is one document: its id, title, text, and the ids it references in order.

Other documents cite a topic as `winter:/workspace/<id>`; the `workspace` segment names this product and is never part
of the id, so read it with `%program% context <id>`.

## Help

```text
Read built-in guidance or list topics with 'context topics'

Usage: winter workspace context [OPTIONS] [TOPIC]

Arguments:
  [TOPIC]  The id of the topic, as `context topics` lists it

Options:
      --json  Print the topic as one JSON document
  -h, --help  Print help
```
