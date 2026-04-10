# pi-rewind-extension

A Bun-based Pi extension that adds a Claude Code-style `/rewind` command.

It does two things:

- conversation rewind via Pi's built-in tree navigation
- tracked code rewind via a hybrid model:
  - git checkpoints for repo-tracked bash changes
  - non-git snapshots for built-in `edit`/`write` changes
  - deletion of newly created untracked bash files during rewind

## Install

```bash
pi install git:github.com/trotsky1997/pi-rewind-extension

# or

pi install /absolute/path/to/pi-rewind-extension
```

Or try it for one run:

```bash
pi -e ./pi-rewind-extension
```

## What `/rewind` does

- shows earlier user prompts from the current branch
- lets you jump back to the point before the selected prompt
- restores the selected prompt into the editor so you can branch from there
- optionally restores hybrid code checkpoints from later turns

## Current tracking limits

Tracked code rewind is split by change type:

- git checkpoints cover repo-tracked changes made by bash commands
- non-git snapshots cover built-in `edit` and `write` changes
- newly created untracked bash files are deleted on rewind when they were
  first observed after a bash command

It does not try to rewind:

- manual edits outside Pi
- content edits to pre-existing untracked files changed only by bash
- arbitrary external processes
- ignored files created by bash

The command calls this out before applying code restoration.

## Storage

Snapshot backups are stored under:

```text
.pi/rewind-extension/snapshots/<session-id>/
```

Snapshot metadata is persisted as append-only custom session entries so it
survives reloads and branch switches on the active branch.

## Development

```bash
bun install
bun test
bun run test:e2e
```

The e2e test uses the local `pi` CLI and your configured model credentials. It
creates a temporary git repo, runs two real Pi turns, drives `/rewind` through a
PTY, and verifies the hybrid git + non-git file restore.
