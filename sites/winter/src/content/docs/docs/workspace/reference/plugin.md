---
title: "winter workspace plugin"
description: "Run a dashboard plugin's observation or action"
editUrl: "https://github.com/c5xlabs/winter-workspace/blob/v0.1.0/crates/core/topics/plugin.md"
sidebar:
  label: "plugin"
---

Type `winter workspace` where this page says `winter-workspace`, which is the program it runs.

- Read `%program% context plugin/observe` to run an observation over named subjects and print what it decoded.
- Read `%program% context plugin/act` to run an action for one subject, or print its request.

## Help

```text
Run a dashboard plugin's observation or action

Usage: winter workspace plugin [COMMAND]

Commands:
  act      Run a plugin's action for one subject, as the dashboard does
  observe  Run a plugin's observation over subjects, as the dashboard does

Options:
  -h, --help  Print help
```
