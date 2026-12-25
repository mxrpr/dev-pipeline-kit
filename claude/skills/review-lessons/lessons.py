#!/usr/bin/env python3
"""Review lessons matrix: count the mistakes that reviews of this project keep finding.

  lessons.py init                                      add the matrix section and the candidates file
  lessons.py hit <row> [<row>...]                      an accepted finding matched these matrix rows
  lessons.py candidate "<pattern>"                     no row or candidate matched: record a new pattern
  lessons.py candidate C<n>                            an accepted finding matched this candidate
  lessons.py promote C<n> "<when you...>" "<do this>"  move a candidate into the matrix
  lessons.py list                                      show the candidates

Option: --branch <name> (default: the current branch). A branch counts once per row or candidate.
The files live in the main checkout, so this works from any worktree or subfolder of the repository.
"""
import os
import re
import subprocess
import sys
from pathlib import Path

try:
    import fcntl
except ImportError:
    # shortcut: no lock on Windows (no fcntl), parallel sessions there can lose an update; use msvcrt.locking if that matters.
    fcntl = None

MAX_ROWS = 20
MATRIX = "CLAUDE.local.md"
CANDIDATES = ".claude/review-lessons-candidates.md"
# \ufeff?: an editor can put a byte order mark before the heading on the first line.
HEADING = re.compile(r"^\ufeff?## Review lessons matrix.*$", re.M)
NEXT_HEADING = re.compile(r"^#{1,2} ", re.M)
# The lookahead (?=\r?$) keeps a CRLF line end outside the match, so a rewritten line keeps it.
ROW = re.compile(r"^\| (\d+) \| (.*) \| (\d+) \| (\d+) \| ([^|\r\n]*) \|(?=\r?$)", re.M)
HEADER = re.compile(r"^\| # \| When you\.\.\. \|.*\n\|[-|: ]+\|(?=\r?$)", re.M)
CAND = re.compile(r"^\| C(\d+) \| (.*) \| (\d+) \| ([^|\r\n]*) \|(?=\r?$)", re.M)

SECTION = """## Review lessons matrix

Mistakes that reviews of this project keep finding. **Use it twice:** when you plan, pick the rows
that match the change; before you report done, check the diff against them and name the row numbers
you checked. A row is no reason to add a new mechanism: if a rule needs one, put it in the plan first.

`Seen` = branches that made the mistake. `Again` = branches that made it after the row existed,
marked `*`. After every review, update the counts with the `devkit:review-lessons` skill; never edit
them by hand. Keep it small: at most 20 rows. When `Again` reaches 2, the rule does not work as text:
make it a lint, test or script.

| # | When you... | Do this | Seen | Again | Branches |
|---|---|---|---|---|---|
"""

CANDIDATES_TEXT = """# Review lessons candidates

Patterns that reviews found but no matrix row covers yet. Updated by the `devkit:review-lessons`
skill; do not edit the counts by hand.

| # | Pattern | Seen | Branches |
|---|---|---|---|
"""


def git(cwd, *args):
    try:
        return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    except FileNotFoundError:
        sys.exit("error: git is not installed or not on PATH")


def repo():
    """Return (main checkout, git common dir): the first worktree is the main checkout."""
    listing = git(Path.cwd(), "worktree", "list", "--porcelain")
    if listing.returncode:
        sys.exit("error: not inside a git repository; run this from the project or one of its worktrees")
    first = listing.stdout.split("\n\n")[0].splitlines()
    if "bare" in first:
        sys.exit("error: the repository is bare, so there is no main checkout to hold CLAUDE.local.md")
    root = Path(first[0].removeprefix("worktree "))
    common = git(root, "rev-parse", "--git-common-dir").stdout.strip()
    return root, root / common  # an absolute common dir replaces root


def branch_label(given):
    if given is None:
        given = git(Path.cwd(), "branch", "--show-current").stdout.strip()
        if given in ("", "main", "master"):
            sys.exit(f"error: the current branch is {given or 'none (detached HEAD)'}, and counts belong to "
                     "work branches. Run this inside the work branch's worktree, or pass --branch <name>")
    label = given.replace("|", "/")
    if not label or re.search(r"[\s*]", label):
        sys.exit("error: --branch needs a branch name without spaces or '*'")
    return label


def clean(text):
    """One line without `|`, so the text cannot break the table."""
    text = " ".join(text.replace("|", "/").split())
    if not text:
        sys.exit("error: empty text; nothing changed")
    return text


def read(path):
    with open(path, encoding="utf-8", newline="") as f:
        return f.read()


def save(path, text):
    """Replace the file atomically: a crash or another session never sees half a file."""
    path = path.resolve()
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        with open(tmp, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        if path.exists():
            os.chmod(tmp, path.stat().st_mode)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def section(text):
    """Return (start, end) of the matrix section, from its heading to the next level-1 or level-2 heading."""
    head = HEADING.search(text)
    if not head:
        return None
    following = NEXT_HEADING.search(text, head.end())
    return head.start(), following.start() if following else len(text)


def load_matrix(root):
    path = root / MATRIX
    text = read(path) if path.exists() else ""
    bounds = section(text)
    if not bounds:
        sys.exit(f"error: no '## Review lessons matrix' section in {path}; set it up with init")
    return path, text, *bounds


def load_candidates(root):
    path = root / CANDIDATES
    if not path.exists():
        sys.exit(f"error: {path} is missing; set it up with init")
    text = read(path)
    return path, text, {m[1]: m for m in CAND.finditer(text)}


def init(root, common):
    path = root / MATRIX
    text = read(path) if path.exists() else ""
    if section(text):
        print(f"init: {path} already has the matrix section")
    else:
        gap = "" if not text else "\n" if text.endswith("\n") else "\n\n"
        save(path, text + gap + SECTION)
        print(f"init: added the matrix section to {path}")
    candidates = root / CANDIDATES
    if candidates.exists():
        print(f"init: {candidates} already exists")
    else:
        candidates.parent.mkdir(exist_ok=True)
        save(candidates, CANDIDATES_TEXT)
        print(f"init: created {candidates}")
    missing = [p for p in (MATRIX, CANDIDATES) if git(root, "check-ignore", "-q", p).returncode != 0]
    if missing:
        exclude = common / "info" / "exclude"
        exclude.parent.mkdir(exist_ok=True)
        old = read(exclude) if exclude.exists() else ""
        gap = "" if not old or old.endswith("\n") else "\n"
        save(exclude, old + gap + "".join(f"/{p}\n" for p in missing))
        print(f"init: added {', '.join(missing)} to {exclude}")


def hit(root, rows, branch):
    path, text, start, end = load_matrix(root)
    body = text[start:end]
    unknown = set(rows) - {m[1] for m in ROW.finditer(body)}
    if unknown:
        sys.exit(f"error: unknown row(s) {', '.join(sorted(unknown))}; nothing changed")

    def update(m):
        if m[1] not in rows:
            return m[0]
        names = m[5].split()
        before = sum(n.endswith("*") for n in names)
        if branch in names:  # in the row before it existed: it made the mistake again
            names[names.index(branch)] = branch + "*"
        elif branch + "*" not in names:
            names.append(branch + "*")
        again = sum(n.endswith("*") for n in names)
        print(f"matrix: row {m[1]}, Seen {len(names)}, Again {before} -> {again}")
        if again >= 2:
            print(f"  ACTION: row {m[1]} does not work as text. Propose a lint, test or script that checks it, "
                  "or a sharper rule.")
        return f"| {m[1]} | {m[2]} | {len(names)} | {again} | {' '.join(names)} |"

    save(path, text[:start] + ROW.sub(update, body) + text[end:])


def candidate(root, what, branch):
    path, text, found = load_candidates(root)
    if re.fullmatch(r"C\d+", what):
        m = found.get(what[1:])
        if not m:
            sys.exit(f"error: unknown candidate {what}; nothing changed")
        names = m[4].split()
        if branch not in names:
            names.append(branch)
        text = text[:m.start()] + f"| {what} | {m[2]} | {len(names)} | {' '.join(names)} |" + text[m.end():]
        print(f"candidate: {what}, Seen {len(names)}")
        if len(names) >= 2:
            print(f'  ACTION: {what} is in {len(names)} branches. Propose to the user: '
                  f'promote {what} "<when you...>" "<do this>"')
    else:
        what = clean(what)
        number = max(map(int, found), default=0) + 1
        text = text.rstrip("\r\n") + f"\n| C{number} | {what} | 1 | {branch} |\n"
        print(f"candidate: added C{number}")
    save(path, text)


def promote(root, cid, when, do):
    when, do = clean(when), clean(do)
    cpath, ctext, found = load_candidates(root)
    m = found.get(cid[1:])
    if not m:
        sys.exit(f"error: unknown candidate {cid}; nothing changed")
    path, text, start, end = load_matrix(root)
    body = text[start:end]
    rows = list(ROW.finditer(body))
    if len(rows) >= MAX_ROWS:
        sys.exit(f"error: the matrix has {len(rows)} rows, the maximum is {MAX_ROWS}. Remove the weakest row "
                 "(low Seen, Again 0) first, after counting every pending [row n] tag: the number of a removed "
                 "last row is given to the next promoted row. Nothing changed")
    anchor = rows[-1] if rows else HEADER.search(body)
    if not anchor:
        sys.exit(f"error: no '| # | When you... |' table in the matrix section of {path}; nothing changed")
    # Highest number + 1: removing a middle row never reuses its number, removing the last row does.
    number = max((int(r[1]) for r in rows), default=0) + 1
    names = [n.rstrip("*") for n in m[4].split()]
    eol = "\r\n" if body.startswith("\r\n", anchor.end()) else "\n"
    row = f"{eol}| {number} | {when} | {do} | {len(names)} | 0 | {' '.join(names)} |"
    save(path, text[:start] + body[:anchor.end()] + row + body[anchor.end():] + text[end:])
    save(cpath, ctext[:m.start()] + re.sub(r"^\r?\n", "", ctext[m.end():]))
    print(f"matrix: added row {number} from {cid}, Seen {len(names)}")


def main(args):
    branch = None
    if "--branch" in args:
        i = args.index("--branch")
        if i + 1 >= len(args):
            sys.exit(__doc__)
        branch = args.pop(i + 1)
        args.pop(i)
    command, rest = (args[0], args[1:]) if args else ("", [])
    valid = {
        "init": not rest,
        "list": not rest,
        "hit": bool(rest) and all(r.isdigit() for r in rest),
        "candidate": len(rest) == 1,
        "promote": len(rest) == 3 and re.fullmatch(r"C\d+", rest[0]) is not None,
    }
    if not valid.get(command):
        sys.exit(__doc__)
    root, common = repo()
    if command == "list":
        print(load_candidates(root)[1], end="")
        return
    label = branch_label(branch) if command in ("hit", "candidate") else None
    # Sessions in several worktrees write the same files: one lock in the shared git dir.
    with open(common / "review-lessons.lock", "w") as lock:
        if fcntl:
            fcntl.flock(lock, fcntl.LOCK_EX)
        if command == "init":
            init(root, common)
        elif command == "hit":
            hit(root, rest, label)
        elif command == "candidate":
            candidate(root, rest[0], label)
        else:
            promote(root, *rest)


if __name__ == "__main__":
    main(sys.argv[1:])
