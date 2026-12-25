---
name: critique
description: Trigger this skill when the user asks to run critique, run the AI PR reviewer, review a PR, or check uncommitted changes.
---

# Critique Code Review Skill

When the user asks you to perform a code review, run critique, evaluate changes, or check uncommitted diffs:

## Instructions

1. Run the `critique` CLI via an interactive bash session using the smart resolver hierarchy (sibling `../critique`, bundled `./bin/critique.js`, user data directories, user-local `~/.local/bin/critique`, or system `$PATH`):
   ```bash
   bash -i -c 'if [ -f ../critique/bin/critique.js ]; then node ../critique/bin/critique.js; elif [ -f ./bin/critique.js ]; then node ./bin/critique.js; elif [ -f "$HOME/Library/Application Support/critique/bin/critique.js" ]; then node "$HOME/Library/Application Support/critique/bin/critique.js"; elif [ -f "${XDG_DATA_HOME:-$HOME/.local/share}/critique/bin/critique.js" ]; then node "${XDG_DATA_HOME:-$HOME/.local/share}/critique/bin/critique.js"; elif [ -x ~/.local/bin/critique ]; then ~/.local/bin/critique; else critique; fi'
   ```

2. **Flag Guidance**:
   Append options to the resolver command based on user intent:
   - `-s, --staged`: Review only staged git changes (`git diff --cached`).
   - `-b, --base <ref>`: Review changes against a specific base branch or commit (e.g., `--base origin/main`).
   - `-p, --pr <number>`: Review a pull request by number using the GitHub CLI (`gh pr diff <number>`).
   - `-c, --commit <range>`: Review only changes within the specified non-empty git commit range (e.g., `--commit HEAD~1..HEAD`).
   - `--standards <path>`: Custom path to a markdown review standards document, overriding the discovery cascade.
   - `--fail-on-severity <level>`: Exit with code 1 when findings meet the severity threshold (`critical`, `error`, `warning`, or `none`; default: `none`).
   - `--strict`: Equivalent to `--fail-on-severity error` (exit with code 1 for blocking critical/error findings).
   - `--max-diff-chars <chars>`: Maximum total diff characters to review (default: `120000`; env `CRITIQUE_MAX_DIFF_CHARS`).
   - `--max-file-diff-chars <chars>`: Maximum per-file diff characters; larger files are omitted whole and reported (default: `40000`; env `CRITIQUE_MAX_FILE_DIFF_CHARS`).
   - `--timeout <ms>`: Model request timeout in milliseconds (default: `60000`).
   - `--json`: Output raw structured JSON instead of formatted Markdown.
   - `-v, --version`: Show the version number and exit.
   - `-h, --help`: Show the CLI help message and exit.

3. **Output Presentation**:
   - Wait for the command to complete.
   - Present the resulting Markdown output directly to the user.

4. **Conventional Commit Generation**:
   - If the Confidence level is "High" and there are no unresolved issues or blocking findings, proactively generate a Conventional Commit message based on the summary and provide it to the user so they can easily commit the changes.
