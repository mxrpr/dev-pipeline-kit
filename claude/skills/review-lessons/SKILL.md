---
name: review-lessons
description: >
  Keep the project's review lessons matrix: a small table in CLAUDE.local.md of mistakes that
  reviews keep finding. Use to set it up when the user asks ("set up the review lessons matrix",
  init), and to update it after a code-review verdict, a branch review or a comprehensive review.
  Does nothing in a project without a "Review lessons matrix" section, unless the user asks for init.
---

# Review lessons matrix

The matrix is the `## Review lessons matrix` section of `CLAUDE.local.md` in the main checkout, so
every session and worktree loads it. Patterns not yet in it wait in
`.claude/review-lessons-candidates.md`. The script `${CLAUDE_SKILL_DIR}/lessons.py` does all counting:
run it directly (it is executable; on Windows run it with `python`). Never edit the counts by hand.

Commands, from the main checkout or any worktree (`--branch <name>` overrides the current branch):

- `init`: add the section and the candidates file, keep them out of git. Safe to repeat.
- `hit <n> [<n>...]`: findings matched these rows.
- `candidate C<n>` or `candidate "<pattern>"`: a finding matched a candidate, or a new pattern.
- `promote C<n> "<when you...>" "<do this>"`: move a candidate into the matrix (max 20 rows).
  The new row gets the highest number + 1, so removing the last row frees its number: count every
  pending `[row n]` tag before you remove a row.
- `list`: show the candidates.

If the project's own section has its own update instructions (its own script), follow those
instead of this skill, so nothing is counted twice.

## Init

Only when the user asks. Run `init`. Then, if `.full-review/**/05-final-report.md` files exist in
the main checkout or its worktrees, offer to seed the matrix from them:

1. Read them. Keep the accepted Critical, High and Medium findings tagged `introduced`.
2. If the matrix already has rows, match each finding against them first and record matches with
   `hit <n> --branch <branch of that worktree>`. Group the rest by general pattern, and record each with `candidate "<pattern>" --branch <branch of that worktree>`
   (or `candidate C<n> --branch ...` when the pattern is already there).
3. Show the user the patterns with 2 or more branches, with a proposed "When you..." and "Do this"
   for each. Run `promote` only for the ones they approve.

## After a review

After a part is done or stopped, after a branch review, and after a comprehensive review:

1. Take the accepted Critical, High and Medium findings of all review rounds. Skip rejected and
   pre-existing findings. No such finding: nothing to run.
2. Always pass `--branch <the work branch>`: the session may run in a checkout on another branch.
   Take the name from the session context or a git agent. Work done directly on `main` or `master`
   gets a short name for the work instead.
3. Findings without a tag (a comprehensive review adds none): match each against the rows yourself
   first, so a known mistake is not recorded again as a candidate.
4. `[row n]` findings: `hit <n>...` once, with all rows.
5. `[no row]` findings: run `list` first. Use `candidate C<n>` if one matches, else
   `candidate "<general pattern, one sentence>"`. Skip a one-off mistake with no pattern. A pattern
   holds no names, secrets or real data.
6. Show every `ACTION` line to the user with a concrete proposal (the row text to promote, or the
   lint, test or script that would check the rule). `promote`, a rule change, a lint or a CI change
   needs their OK.
