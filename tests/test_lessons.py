"""Tests for claude/skills/review-lessons/lessons.py, run against real temporary git repositories.

Run: python3 -m unittest discover -s tests
"""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "claude" / "skills" / "review-lessons" / "lessons.py"
CANDIDATES = Path(".claude") / "review-lessons-candidates.md"

MATRIX = """# Notes

| # | When you... | Do this | Seen | Again | Branches |
|---|---|---|---|---|---|
| 1 | other table | keep me | 1 | 0 | old-x |

## Review lessons matrix (custom)

Our own text.

| # | When you... | Do this | Seen | Again | Branches |
|---|---|---|---|---|---|
| 1 | add a guard | test it | 1 | 0 | old-x |
| 2 | write a doc | check it | 2 | 0 | old-x old-y |

### Update
Our own instructions.

## Later

| 1 | later table | keep me too | 1 | 0 | old-x |
"""

CANDIDATE_FILE = """# Review lessons candidates

| # | Pattern | Seen | Branches |
|---|---|---|---|
| C1 | forgot a timeout | 2 | feat-a feat-b |
| C2 | logged a secret | 1 | feat-a |
"""


class LessonsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.env = {**os.environ, "HOME": str(self.tmp), "GIT_CONFIG_NOSYSTEM": "1",
                    "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com",
                    "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}
        self.root = self.tmp / "main"
        self.git("init", "-q", "-b", "main", str(self.root), cwd=self.tmp)
        self.git("commit", "-q", "--allow-empty", "-m", "start")
        self.git("checkout", "-q", "-b", "feat-a")

    def git(self, *args, cwd=None):
        return subprocess.run(["git", *args], cwd=cwd or self.root, env=self.env, check=True,
                              capture_output=True, text=True).stdout

    def lessons(self, *args, cwd=None, ok=True):
        result = subprocess.run([sys.executable, str(SCRIPT), *args], cwd=cwd or self.root, env=self.env,
                                capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, ok, result.stdout + result.stderr)
        return result.stdout + result.stderr

    def write(self, rel, text):
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def read(self, rel):
        return (self.root / rel).read_text(encoding="utf-8")

    def seed(self):
        self.write("CLAUDE.local.md", MATRIX)
        self.write(CANDIDATES, CANDIDATE_FILE)

    def row(self, number):
        section = self.read("CLAUDE.local.md").split("## Review lessons matrix")[1]
        return next(line for line in section.splitlines() if line.startswith(f"| {number} |"))

    def test_init_twice_changes_nothing_the_second_time(self):
        self.assertIn("added the matrix section", self.lessons("init"))
        matrix, candidates = self.read("CLAUDE.local.md"), self.read(CANDIDATES)
        self.assertTrue(matrix.startswith("## Review lessons matrix\n"))
        self.assertTrue(matrix.endswith("| # | When you... | Do this | Seen | Again | Branches |\n|---|---|---|---|---|---|\n"))
        self.assertIn("devkit:review-lessons", matrix)
        self.assertIn("| # | Pattern | Seen | Branches |", candidates)

        out = self.lessons("init")
        self.assertIn("already has the matrix section", out)
        self.assertIn("already exists", out)
        self.assertEqual(self.read("CLAUDE.local.md"), matrix)
        self.assertEqual(self.read(CANDIDATES), candidates)

    def test_init_keeps_existing_content(self):
        self.write("CLAUDE.local.md", "# Mine\nkeep this")
        self.lessons("init")
        self.assertTrue(self.read("CLAUDE.local.md").startswith("# Mine\nkeep this\n\n## Review lessons matrix\n"))

    def test_init_keeps_an_existing_custom_section_and_candidates(self):
        self.seed()
        self.write(CANDIDATES, "my candidates\n")
        self.lessons("init")
        self.assertEqual(self.read("CLAUDE.local.md"), MATRIX)
        self.assertEqual(self.read(CANDIDATES), "my candidates\n")

    def test_init_adds_ignore_entries_once(self):
        self.lessons("init")
        self.lessons("init")
        exclude = (self.root / ".git" / "info" / "exclude").read_text()
        self.assertEqual(exclude.count("/CLAUDE.local.md\n"), 1)
        self.assertEqual(exclude.count("/.claude/review-lessons-candidates.md\n"), 1)
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_init_skips_a_path_that_is_already_ignored(self):
        self.write(".gitignore", "CLAUDE.local.md\n")
        self.lessons("init")
        exclude = (self.root / ".git" / "info" / "exclude").read_text()
        self.assertNotIn("/CLAUDE.local.md", exclude)
        self.assertIn("/.claude/review-lessons-candidates.md\n", exclude)

    def test_nested_worktree_writes_to_the_main_checkout(self):
        self.git("worktree", "add", "-q", "-b", "feat-w", ".worktrees/wt")
        sub = self.root / ".worktrees" / "wt" / "sub"
        sub.mkdir()
        self.lessons("init", cwd=sub)
        self.lessons("candidate", "forgot a timeout", cwd=sub)
        self.assertIn("| C1 | forgot a timeout | 1 | feat-w |", self.read(CANDIDATES))
        self.assertTrue(self.read("CLAUDE.local.md").startswith("## Review lessons matrix\n"))
        self.assertFalse((self.root / ".worktrees" / "wt" / "CLAUDE.local.md").exists())
        self.assertFalse((self.root / ".worktrees" / "wt" / CANDIDATES).exists())

    def test_outside_a_git_repo_is_an_error(self):
        outside = self.tmp / "plain"
        outside.mkdir()
        self.assertIn("not inside a git repository", self.lessons("list", cwd=outside, ok=False))

    def test_a_branch_counts_once_per_row(self):
        self.seed()
        self.lessons("hit", "1", "--branch", "feat-b")
        self.lessons("hit", "1", "1", "--branch", "feat-b")
        self.assertEqual(self.row(1), "| 1 | add a guard | test it | 2 | 1 | old-x feat-b* |")

    def test_star_and_again(self):
        self.seed()
        out = self.lessons("hit", "2", "--branch", "old-x")
        self.assertEqual(self.row(2), "| 2 | write a doc | check it | 2 | 1 | old-x* old-y |")
        self.assertIn("matrix: row 2, Seen 2, Again 0 -> 1", out)
        self.assertNotIn("ACTION", out)

        out = self.lessons("hit", "2", "--branch", "feat-b")
        self.assertEqual(self.row(2), "| 2 | write a doc | check it | 3 | 2 | old-x* old-y feat-b* |")
        self.assertIn("matrix: row 2, Seen 3, Again 1 -> 2", out)
        self.assertIn("ACTION: row 2 does not work as text", out)

    def test_hit_uses_the_current_branch(self):
        self.seed()
        self.lessons("hit", "1")
        self.assertEqual(self.row(1), "| 1 | add a guard | test it | 2 | 1 | old-x feat-a* |")

    def test_other_tables_stay_byte_identical(self):
        self.seed()
        self.lessons("hit", "1", "--branch", "old-x")
        self.assertEqual(self.read("CLAUDE.local.md"), MATRIX.replace(
            "| 1 | add a guard | test it | 1 | 0 | old-x |", "| 1 | add a guard | test it | 1 | 1 | old-x* |"))

    def test_candidate_counts_and_action_at_two_branches(self):
        self.lessons("init")
        out = self.lessons("candidate", "called | a\nservice without timeout")
        self.assertIn("candidate: added C1", out)
        self.assertNotIn("ACTION", out)
        self.assertIn("| C1 | called / a service without timeout | 1 | feat-a |", self.read(CANDIDATES))

        self.lessons("candidate", "C1")
        out = self.lessons("candidate", "C1", "--branch", "feat-b")
        self.assertIn("candidate: C1, Seen 2", out)
        self.assertIn('ACTION: C1 is in 2 branches. Propose to the user: promote C1 "<when you...>" "<do this>"', out)
        self.assertIn("| C1 | called / a service without timeout | 2 | feat-a feat-b |", self.read(CANDIDATES))
        self.assertIn("candidate: added C2", self.lessons("candidate", "another"))

    def test_unknown_row_or_candidate_changes_nothing(self):
        self.seed()
        self.assertIn("unknown row(s) 9", self.lessons("hit", "1", "9", "--branch", "feat-b", ok=False))
        self.assertIn("unknown candidate C9", self.lessons("candidate", "C9", ok=False))
        self.assertIn("unknown candidate C9", self.lessons("promote", "C9", "when", "do", ok=False))
        self.assertEqual(self.read("CLAUDE.local.md"), MATRIX)
        self.assertEqual(self.read(CANDIDATES), CANDIDATE_FILE)

    def test_hit_without_a_matrix_section_is_an_error(self):
        self.write("CLAUDE.local.md", "# Mine\n")
        self.assertIn("set it up with init", self.lessons("hit", "1", ok=False))
        self.assertEqual(self.read("CLAUDE.local.md"), "# Mine\n")

    def test_main_master_and_detached_are_refused_without_branch(self):
        self.seed()
        self.git("checkout", "-q", "main")
        self.assertIn("pass --branch", self.lessons("hit", "1", ok=False))
        self.git("checkout", "-q", "-b", "master")
        self.assertIn("pass --branch", self.lessons("hit", "1", ok=False))
        self.git("checkout", "-q", "--detach")
        self.assertIn("detached", self.lessons("candidate", "C2", ok=False))
        self.assertEqual(self.read("CLAUDE.local.md"), MATRIX)
        self.assertEqual(self.read(CANDIDATES), CANDIDATE_FILE)

        self.lessons("hit", "1", "--branch", "main")
        self.assertEqual(self.row(1), "| 1 | add a guard | test it | 2 | 1 | old-x main* |")

    def test_branch_label_replaces_pipe(self):
        self.seed()
        self.lessons("hit", "1", "--branch", "a|b")
        self.assertEqual(self.row(1), "| 1 | add a guard | test it | 2 | 1 | old-x a/b* |")

    def test_promote_moves_a_candidate_into_the_matrix(self):
        self.seed()
        out = self.lessons("promote", "C1", "call | a service", "set a\ntimeout")
        self.assertIn("matrix: added row 3 from C1, Seen 2", out)
        self.assertEqual(self.row(3), "| 3 | call / a service | set a timeout | 2 | 0 | feat-a feat-b |")
        self.assertIn("| 2 | write a doc | check it | 2 | 0 | old-x old-y |\n| 3 | call", self.read("CLAUDE.local.md"))
        self.assertEqual(self.read(CANDIDATES), CANDIDATE_FILE.replace("| C1 | forgot a timeout | 2 | feat-a feat-b |\n", ""))

    def test_promote_into_an_empty_matrix(self):
        self.lessons("init")
        self.lessons("candidate", "forgot a timeout")
        self.lessons("promote", "C1", "call a service", "set a timeout")
        self.assertTrue(self.read("CLAUDE.local.md").endswith(
            "|---|---|---|---|---|---|\n| 1 | call a service | set a timeout | 1 | 0 | feat-a |\n"))
        self.assertNotIn("C1", self.read(CANDIDATES))

    def test_promote_refuses_above_twenty_rows(self):
        rows = "".join(f"| {n} | when | do | 1 | 0 | old-x |\n" for n in range(1, 21))
        matrix = "## Review lessons matrix\n\n| # | When you... | Do this | Seen | Again | Branches |\n|---|---|---|---|---|---|\n" + rows
        self.write("CLAUDE.local.md", matrix)
        self.write(CANDIDATES, CANDIDATE_FILE)
        self.assertIn("Remove the weakest row", self.lessons("promote", "C1", "when", "do", ok=False))
        self.assertEqual(self.read("CLAUDE.local.md"), matrix)
        self.assertEqual(self.read(CANDIDATES), CANDIDATE_FILE)

        self.write("CLAUDE.local.md", matrix.replace("| 20 | when | do | 1 | 0 | old-x |\n", ""))
        self.lessons("promote", "C1", "when", "do")
        self.assertEqual(self.row(20), "| 20 | when | do | 2 | 0 | feat-a feat-b |")

    def test_a_level_one_heading_ends_the_section(self):
        tail = "# Other notes\n\n| # | When you... | Do this | Seen | Again | Branches |\n|---|---|---|---|---|---|\n| 1 | mine | keep | 1 | 0 | old-x |\n"
        self.write("CLAUDE.local.md", "## Review lessons matrix\n\n| # | When you... | Do this | Seen | Again | Branches |\n|---|---|---|---|---|---|\n| 1 | add a guard | test it | 1 | 0 | old-x |\n\n" + tail)
        self.write(CANDIDATES, CANDIDATE_FILE)
        self.lessons("hit", "1", "--branch", "feat-b")
        self.lessons("promote", "C1", "call a service", "set a timeout")
        self.assertEqual(self.read("CLAUDE.local.md"), "## Review lessons matrix\n\n| # | When you... | Do this | Seen | Again | Branches |\n|---|---|---|---|---|---|\n| 1 | add a guard | test it | 2 | 1 | old-x feat-b* |\n| 2 | call a service | set a timeout | 2 | 0 | feat-a feat-b |\n\n" + tail)

    def test_a_byte_order_mark_before_the_heading_is_still_the_section(self):
        self.write("CLAUDE.local.md", "\ufeff## Review lessons matrix\n\n| # | When you... | Do this | Seen | Again | Branches |\n|---|---|---|---|---|---|\n| 1 | add a guard | test it | 1 | 0 | old-x |\n")
        self.lessons("init")
        self.assertEqual(self.read("CLAUDE.local.md").count("## Review lessons matrix"), 1)
        self.lessons("hit", "1", "--branch", "feat-b")
        self.assertEqual(self.row(1), "| 1 | add a guard | test it | 2 | 1 | old-x feat-b* |")

    def test_branch_with_space_or_star_is_refused(self):
        self.seed()
        self.assertIn("without spaces or '*'", self.lessons("hit", "1", "--branch", "a b", ok=False))
        self.assertIn("without spaces or '*'", self.lessons("hit", "1", "--branch", "a*", ok=False))
        self.assertEqual(self.read("CLAUDE.local.md"), MATRIX)

    def test_empty_text_is_refused(self):
        self.seed()
        self.assertIn("empty text", self.lessons("candidate", " \n ", ok=False))
        self.assertIn("empty text", self.lessons("promote", "C1", "when", "  ", ok=False))
        self.assertEqual(self.read("CLAUDE.local.md"), MATRIX)
        self.assertEqual(self.read(CANDIDATES), CANDIDATE_FILE)

    def test_crlf_files_keep_crlf(self):
        (self.root / "CLAUDE.local.md").write_bytes(MATRIX.replace("\n", "\r\n").encode())
        (self.root / ".claude").mkdir()
        (self.root / CANDIDATES).write_bytes(CANDIDATE_FILE.replace("\n", "\r\n").encode())
        self.lessons("hit", "1", "--branch", "feat-b")
        self.lessons("promote", "C1", "call a service", "set a timeout")
        text = (self.root / "CLAUDE.local.md").read_bytes().decode()
        self.assertNotRegex(text, r"(?<!\r)\n")
        self.assertIn("| 1 | add a guard | test it | 2 | 1 | old-x feat-b* |\r\n", text)
        self.assertIn("| 2 | write a doc | check it | 2 | 0 | old-x old-y |\r\n| 3 | call a service | set a timeout | 2 | 0 | feat-a feat-b |\r\n", text)
        self.assertNotRegex((self.root / CANDIDATES).read_bytes().decode(), r"(?<!\r)\n|C1")

    def test_promote_without_a_table_changes_nothing(self):
        self.write("CLAUDE.local.md", "## Review lessons matrix\n\nNo table yet.\n")
        self.write(CANDIDATES, CANDIDATE_FILE)
        self.assertIn("no '| # | When you... |' table", self.lessons("promote", "C1", "when", "do", ok=False))
        self.assertEqual(self.read("CLAUDE.local.md"), "## Review lessons matrix\n\nNo table yet.\n")
        self.assertEqual(self.read(CANDIDATES), CANDIDATE_FILE)

    def test_twenty_parallel_hits_all_land(self):
        self.seed()
        procs = [subprocess.Popen([sys.executable, str(SCRIPT), "hit", "1", "--branch", f"p{n}"], cwd=self.root,
                                  env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
                 for n in range(1, 21)]
        for proc in procs:
            _, err = proc.communicate(timeout=60)
            self.assertEqual(proc.returncode, 0, err)
        cells = self.row(1).split(" | ")
        self.assertEqual(cells[3:5], ["21", "20"])
        self.assertEqual(set(cells[5].rstrip(" |").split()), {"old-x"} | {f"p{n}*" for n in range(1, 21)})


if __name__ == "__main__":
    unittest.main()
