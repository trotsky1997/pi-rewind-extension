#!/usr/bin/env python3
from __future__ import annotations

import os
import pathlib
import re
import subprocess
import sys
import tempfile

try:
    import pexpect
except ImportError as exc:  # pragma: no cover - environment guard
    raise SystemExit("pexpect is required for the interactive /rewind e2e test") from exc

ROOT = pathlib.Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "src" / "index.ts"
PROMPT_1 = (
    "Use only the write tool, not bash. Overwrite tracked.txt with exactly one "
    "line ALPHA and a trailing newline. Create extra.txt with exactly one line "
    "EXTRA and a trailing newline. Then reply with exactly TURN1_DONE_451."
)
PROMPT_2 = (
    "Use only the bash tool, not write. Run a single bash command that overwrites "
    "tracked.txt with exactly one line BETA and a trailing newline, and creates "
    "generated.txt with exactly one line GENERATED and a trailing newline. Then "
    "reply with exactly TURN2_DONE_451."
)
ANSI_PATTERN = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\].*?\x07")


def run(command: list[str], cwd: pathlib.Path, timeout: int = 600) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(
        command,
        cwd=cwd,
        text=True,
        capture_output=True,
        timeout=timeout,
    )
    if result.returncode != 0:
        raise RuntimeError(
            f"Command failed ({result.returncode}): {' '.join(command)}\n"
            f"stdout:\n{result.stdout}\nstderr:\n{result.stderr}"
        )
    return result


def assert_file(path: pathlib.Path, expected: str | None = None, exists: bool = True) -> None:
    if exists:
        if not path.exists():
            raise AssertionError(f"Expected {path} to exist")
        if expected is not None and path.read_text() != expected:
            raise AssertionError(f"Unexpected {path} content: {path.read_text()!r}")
        return
    if path.exists():
        raise AssertionError(f"Expected {path} to be absent, found {path.read_text()!r}")


def main() -> int:
    with tempfile.TemporaryDirectory(prefix="pi-rewind-e2e-") as temp:
        base = pathlib.Path(temp)
        repo = base / "repo"
        sessions = base / "sessions"
        repo.mkdir()
        sessions.mkdir()

        (repo / "tracked.txt").write_text("BASE\n")
        run(["git", "init"], repo)
        run(["git", "config", "user.email", "e2e@example.com"], repo)
        run(["git", "config", "user.name", "E2E"], repo)
        run(["git", "add", "tracked.txt"], repo)
        run(["git", "commit", "-m", "init"], repo)

        run([
            "pi",
            "--session-dir",
            str(sessions),
            "-p",
            "--no-extensions",
            "-e",
            str(EXTENSION),
            PROMPT_1,
        ], repo)
        session_files = list(sessions.rglob("*.jsonl"))
        if len(session_files) != 1:
            raise AssertionError(f"Expected one session file, found {session_files}")
        session = session_files[0]
        assert_file(repo / "tracked.txt", "ALPHA\n")
        assert_file(repo / "extra.txt", "EXTRA\n")

        run([
            "pi",
            "--session",
            str(session),
            "-p",
            "--no-extensions",
            "-e",
            str(EXTENSION),
            PROMPT_2,
        ], repo)
        assert_file(repo / "tracked.txt", "BETA\n")
        assert_file(repo / "generated.txt", "GENERATED\n")

        child = pexpect.spawn(
            f"pi --session {session} --no-extensions -e {EXTENSION}",
            cwd=str(repo),
            encoding="utf-8",
            timeout=300,
        )
        log_path = base / "interactive.log"
        child.logfile = log_path.open("w")

        try:
            child.expect([">", "›", "❯"], timeout=30)
            child.send("/rewind")
            child.send("\r")
            child.expect("Rewind to before", timeout=120)
            child.send("\x1b[B")
            child.send("\r")
            child.expect("Restore code checkpoints too", timeout=120)
            child.send("\r")
            child.expect("Rewound to before:", timeout=180)
        finally:
            child.close(force=True)

        assert_file(repo / "tracked.txt", "BASE\n")
        assert_file(repo / "extra.txt", exists=False)
        assert_file(repo / "generated.txt", exists=False)

        log_text = ANSI_PATTERN.sub("", log_path.read_text(errors="ignore"))
        if "restored 1 git checkpoint + 2 file snapshots" not in log_text:
            raise AssertionError("Expected hybrid restore status in interactive log")

        print("E2E rewind passed")
        print(f"session: {session}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
