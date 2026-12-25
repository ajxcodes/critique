# critique

> Standalone AI Code Reviewer & PR Quality Gatekeeper for CLI, CI/CD, and Antigravity.

[![Release](https://img.shields.io/github/v/release/ajxcodes/critique?style=flat-square)](https://github.com/ajxcodes/critique/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

**Critique** provides automated, intelligent code reviews powered by Google Gemini (with seamless model fallback cascades: `gemini-3.5-flash-lite` ➔ `gemini-3.5-flash` ➔ `gemini-2.5-flash` ➔ `gemini-2.5-pro` ➔ Copilot `gpt-4o`). It operates as a local CLI tool (`critique`), a zero-dependency native GitHub Action, and an autonomous Google Antigravity skill and plugin.

---

## Features

- 🧠 **Tri-Packaging**: Run locally via the `critique` CLI, in CI/CD via `action.yml`, or in Google Antigravity as a skill/plugin.
- 🔄 **Autonomous Model Fallback**: Gracefully cascades through Gemini models on 503/429 errors, with secondary fallback to GitHub Models API (`gpt-4o`).
- 📋 **Standards Cascade Discovery**: Discovers project rules in deterministic priority order:
  1. `.github/critique.md`
  2. `.critique.md`
  3. `.github/ai-reviewer-standards.md` (legacy fallback)
  4. `AGENTS.md`
  5. `STANDARDS.md`
  6. `CONTRIBUTING.md`
- 💬 **GitHub PR Integration**:
  - Automatically queries existing PR review threads via GraphQL, considering only Critique/bot-authored threads (logins ending in `[bot]` or built-in defaults, plus optional `bot_authors`); human threads are untouched.
  - Automatically resolves only discovered Critique/bot-authored threads when the latest diff addresses previous feedback.
  - Posts inline code review comments with severity badges (`🔴 CRITICAL`, `⚠️ WARNING`, `ℹ️ INFO`) and a stable fingerprint marker (`path`, `line`, `severity`, normalized body hash) so reruns do not post duplicates and changed findings post updated comments.
  - Updates the PR description only when `update_pr_description` is opted in; it defaults to `false` and leaves the PR body untouched unless set to `'true'`, while preserving user content outside the `<!-- AI_SUMMARY_START -->`…`<!-- AI_SUMMARY_END -->` block.
  - Posts a comprehensive run summary comment.
- ⚡ **Zero Runtime Dependencies in CI**: Self-contained bundle compiled with `esbuild`.

---

## Installation & Local CLI Usage

### Requirements
- **Node.js 24** (`>=24.0.0`, matching `package.json` `engines` and the action's `actions/setup-node@v7` / `node-version: 24` setup)
- **git** available on your `PATH`
- Optional: the **GitHub CLI (`gh`)** for `--pr <number>` reviews

### Local Installation
```bash
# Symlink or copy bin/critique to your PATH:
ln -sf /path/to/critique/bin/critique ~/.local/bin/critique
```

### Running Locally
```bash
# Review unstaged + staged working tree changes
critique

# Review staged changes only
critique --staged

# Review changes against a base branch/commit
critique --base origin/main

# Review changes within a non-empty git commit range
critique --commit HEAD~1..HEAD

# Review a pull request by number via GitHub CLI
critique --pr 42

# Output structured JSON
critique --json

# Fail with exit code 1 when findings meet a severity threshold
# Levels: critical, error, warning, none (default: none)
critique --fail-on-severity <level>

# Fail with exit code 1 if blocking issues are found
# (--strict is equivalent to --fail-on-severity error)
critique --strict

# Configure diff budgets (defaults: 120000 total / 40000 per file)
# Files exceeding the per-file budget are omitted whole and reported
critique --max-diff-chars 200000 --max-file-diff-chars 50000

# Override standards discovery with a custom markdown file
critique --standards docs/review-standards.md

# Set the model request timeout in milliseconds (default: 60000)
critique --timeout 120000

# Show version or help and exit
critique --version
critique --help
```

### CLI Flags

| Flag | Default | Description |
| --- | --- | --- |
| `-s`, `--staged` | `false` | Review staged changes only (`git diff --cached`); untracked files are not included. |
| `-b`, `--base <ref>` | _(none)_ | Review changes against a base branch/commit with `git diff <ref>...HEAD`; untracked files are not included. |
| `-p`, `--pr <number>` | _(none)_ | Review a pull request by number using `gh pr diff <number>` plus `gh pr view` metadata; untracked files are not included. |
| `-c`, `--commit <range>` | _(none)_ | Review changes within a non-empty safe git commit range (`git diff <range>`), e.g. `critique --commit HEAD~1..HEAD`; untracked files are not included. |
| `--standards <path>` | _(none)_ | Custom markdown review standards document path; overrides the standards discovery cascade. |
| `--fail-on-severity <level>` | `none` | Exit with code 1 when findings meet the severity threshold (`critical`, `error`, `warning`, or `none`). |
| `--strict` | `false` | Equivalent to `--fail-on-severity error`; fails on blocking critical/error findings. |
| `--json` | `false` | Output the review report as structured JSON instead of Markdown. |
| `--timeout <ms>` | `60000` | Model request timeout in milliseconds. |
| `--max-diff-chars <chars>` | `120000` | Maximum total diff characters to review; overrides `CRITIQUE_MAX_DIFF_CHARS`. |
| `--max-file-diff-chars <chars>` | `40000` | Maximum per-file diff characters; larger files are omitted whole; overrides `CRITIQUE_MAX_FILE_DIFF_CHARS`. |
| `-v`, `--version` | _(none)_ | Show the version number and exit. |
| `-h`, `--help` | _(none)_ | Show the CLI help text and exit. |

### Environment Configuration
Critique reads `GEMINI_API_KEY` from:
1. Shell environment variables (`export GEMINI_API_KEY="..."`)
2. Local repository `.env`
3. Home directory `~/.env`

Diff budget thresholds can be configured with `CRITIQUE_MAX_DIFF_CHARS` (total diff characters, default `120000`) and `CRITIQUE_MAX_FILE_DIFF_CHARS` (per-file diff characters, default `40000`). CLI flags `--max-diff-chars <chars>` and `--max-file-diff-chars <chars>` take precedence over these environment variables.

---

## Diff Scope & Provenance

### Review Modes
- **Default (working tree):** runs `git diff HEAD` for staged plus unstaged tracked changes, then collects non-ignored untracked files read-only via `git ls-files --others --exclude-standard` and `git diff --no-index -- /dev/null <file>`. Critique never runs `git add` and never mutates the index or working-tree status. Ignored files and excluded pathspecs (`*.lock`, `*-lock.json`, `*.lockb`, `*.png`, `*.jpg`, `*.svg`, `*.jar`, `*.bin`, `*.map`) are skipped. If there are no working-tree changes, it falls back to `origin/main...HEAD`, then `origin/master...HEAD`.
- **`--staged`:** runs `git diff --cached`; `includeUntracked` is `false`.
- **`--commit <range>`:** runs `git diff <range>` after validating a non-empty safe range; `includeUntracked` is `false`.
- **`--base <ref>`:** runs `git diff <ref>...HEAD`; `includeUntracked` is `false`.
- **`--pr <number>`:** runs `gh pr diff <number>` plus `gh pr view` metadata; `includeUntracked` is `false`.

### Diff Headers
Default working-tree diffs include the read-only untracked notice and every non-empty diff includes a provenance header:

```text
# Diff scope: working tree (include-untracked: non-ignored untracked files are included)
# Diff provenance: mode=working-tree base=HEAD baseSha=<sha> head=HEAD headSha=<sha> includeUntracked=true
```

### Reports & Coverage
- `--json` emits `summary`, `confidenceLevel`, `confidenceExplanation`, `resolvedThreads`, `comments`, `bypassed`, `diagnosticMessage`, `modelUsed`, `provenance`, and `coverage`.
- `provenance` mirrors the diff header fields: `mode`, `baseRef`, `baseSha`, `headRef`, `headSha`, `includeUntracked`, `commitRange`, and `prNumber`.
- `coverage` reports `status` (`full` or `partial`), `totalFiles`, `includedFiles`, `omittedFiles` (with reasons `exceeds-file-budget` or `exceeds-total-budget`), `totalChars`, `includedChars`, `budgetChars`, and `fileBudgetChars`. Files that exceed a budget are omitted whole; the diff is never truncated mid-hunk. Partial coverage lowers confidence and adds a notice.
- CLI diff budgets default to `120000` total / `40000` per file; the action uses a PR default of `max_diff_chars` `250000` total / `max_file_diff_chars` `40000` per file.
- Failure thresholds: the CLI `--fail-on-severity` default is `none`, while the action's `fail_on_severity` default is `error`. `--strict` / `strict: true` fails on blocking critical/error findings, and in the action `strict` takes precedence when both `strict` and `fail_on_severity` are supplied.

---

## GitHub Actions Usage

Add Critique to your `.github/workflows/critique.yml`:

```yaml
name: Critique AI Code Review

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]

permissions:
  pull-requests: write
  issues: write
  contents: write # Needed for GraphQL thread resolution

jobs:
  review:
    runs-on: ubuntu-latest
    if: github.event.pull_request.draft == false
    steps:
      - name: Checkout Repository
        uses: actions/checkout@v7
        with:
          fetch-depth: 0

      - name: Run Critique Reviewer
        uses: ajxcodes/critique@v0.1.8
        with:
          gemini_api_key: ${{ secrets.GEMINI_API_KEY }}
          github_token: ${{ secrets.GITHUB_TOKEN }}
          strict: false
          fail_on_severity: error
```

The `fail_on_severity` input accepts `critical`, `error`, `warning`, or `none` (default: `error`). The `strict` input remains supported and fails on blocking (critical/error) findings, taking precedence when both are supplied.

The optional `max_diff_chars` and `max_file_diff_chars` inputs configure diff budgets for PR reviews (defaults: `250000` total / `40000` per file). The action exposes coverage details through the `diff_coverage` output and warns when coverage is partial.

Updating the PR description is opt-in: `update_pr_description` defaults to `false`, so PR bodies remain untouched unless you explicitly set `update_pr_description: true`. When enabled, Critique preserves user content outside the marked AI summary block and replaces only the `<!-- AI_SUMMARY_START -->`…`<!-- AI_SUMMARY_END -->` section.

Inline comments include a stable fingerprint marker derived from the finding path, line, severity, and normalized body hash, so re-running on the same findings does not duplicate comments while a changed finding posts an updated comment. Thread discovery and auto-resolution only consider Critique/bot-authored threads: logins ending in `[bot]` and built-in defaults are recognized, and the optional `bot_authors` input accepts a comma-separated list of extra bot logins. Human-authored threads are untouched.

### Action Inputs

| Input | Default | Description |
| --- | --- | --- |
| `gemini_api_key` | _(none)_ | Google Gemini API key; falls back to the `GEMINI_API_KEY` environment secret. |
| `github_token` | _(none)_ | GitHub token for PR commenting and thread resolution; falls back to `GITHUB_TOKEN`. |
| `base_ref` | _(none)_ | Base ref/branch to diff against; implicitly defaults to the PR base branch. |
| `standards_path` | _(none)_ | Optional path to a repository review standards markdown file. |
| `post_inline_comments` | `true` | Whether to post inline review comments for findings. |
| `post_summary_comment` | `true` | Whether to post a review run summary comment. |
| `update_pr_description` | `false` | Opt-in: update the PR description inside the `AI_SUMMARY_START`/`AI_SUMMARY_END` markers while preserving user content. |
| `bot_authors` | _(none)_ | Optional comma-separated extra bot logins treated as bot-authored in addition to logins ending in `[bot]` and built-in defaults. |
| `strict` | `false` | Fail the action step when blocking critical/error findings exist. |
| `fail_on_severity` | `error` | Minimum finding severity that fails the action step (`critical`, `error`, `warning`, or `none`). |
| `max_diff_chars` | _(none)_ | Maximum total diff characters to review; implicitly defaults to `250000` for PRs. |
| `max_file_diff_chars` | _(none)_ | Maximum per-file diff characters; larger files are omitted whole; implicitly defaults to `40000`. |

### Action Outputs

| Output | Description |
| --- | --- |
| `summary` | High-level Markdown summary of the review. |
| `confidence` | Confidence level rating (`High`, `Medium`, or `Low`). |
| `is_passing` | Whether the review passed without blocking issues and with high confidence. |
| `has_blocking_issues` | Whether critical or error findings were detected. |
| `error_count` | Total number of critical and error findings. |
| `warning_count` | Total number of warning findings. |
| `diff_provenance` | JSON object describing the reviewed diff provenance with fields `mode`, `baseRef`, `baseSha`, `headRef`, `headSha`, `includeUntracked`, `commitRange`, and `prNumber`. |
| `diff_coverage` | JSON object describing diff coverage with fields `status`, `totalFiles`, `includedFiles`, `omittedFiles`, `totalChars`, `includedChars`, `budgetChars`, and `fileBudgetChars`. |

### Prebuilt Action Bundle

Critique ships a prebuilt action bundle at `dist/index.js`. The composite action sets up Node.js 24 and runs `node "${{ github.action_path }}/dist/index.js"` directly, so consumers do not run `npm ci` or `npm run build` in their jobs and need neither dev toolchains nor network install state.

To prevent the committed bundle from drifting from source, CI runs `npm run verify:bundle`, which rebuilds the action bundle in memory from `src/index.ts` and compares it byte-for-byte against `dist/index.js`. Release workflows also verify the bundle from the tagged source and attach `dist/index.js` plus `dist/index.js.sha256` to each GitHub Release alongside `bin/critique.js`.

To rebuild the bundle locally, run `npm install` if dependencies are not installed yet, then `npm run build` (or `npm run bundle`), commit the updated `dist/index.js`, and run `npm run verify:bundle` to confirm it matches source.

### Local CI Testing with `act`

You can test GitHub Actions CI workflows locally using [`act`](https://github.com/nektos/act):

#### Docker (standard)

```bash
act push --job test
```

#### Podman (rootless)

Start the rootless Podman socket first, then point `act` to it via `DOCKER_HOST`:

```bash
# Start the rootless Podman socket (one-time per session)
systemctl --user start podman.socket

# Run the test job using the Podman socket
DOCKER_HOST=unix://$XDG_RUNTIME_DIR/podman/podman.sock act push --job test
```

> **Tip:** Export `DOCKER_HOST=unix://$XDG_RUNTIME_DIR/podman/podman.sock` in your shell profile so `act` automatically connects to Podman.

---

## Release & Version Sync

`package.json` `version` is the source of truth for the release version. Every release keeps these in lockstep:

- `package.json` `version`
- `plugin.json` `version`
- `README.md` action reference (`ajxcodes/critique@v<version>`)
- `package-lock.json` (`version` and `packages[""].version`)
- `dist/index.js`, rebuilt with the embedded `CRITIQUE_VERSION` value via the `__CRITIQUE_VERSION__` define
- Git tag `vX.Y.Z`

Run `npm run version:sync` (`scripts/release-version.mjs sync`) to rewrite `plugin.json`, `README.md`, and `package-lock.json` from `package.json` and rebuild the bundle. Run `npm run version:verify` (`scripts/release-version.mjs verify`) to confirm all version-bearing files match, or `node scripts/release-version.mjs check vX.Y.Z` to additionally verify a release tag matches `package.json`. The npm `version` lifecycle script runs `version:sync` and stages `plugin.json`, `README.md`, `package-lock.json`, and `dist/index.js`.

In CI, `.github/workflows/ci.yml` runs `node scripts/release-version.mjs prepare` on pushes to `main` and pushes the resulting `chore(release): vX.Y.Z` commit and tag. `.github/workflows/release.yml` verifies tag parity with `check`, runs `npm run verify:bundle`, builds the project, publishes the GitHub Release assets, and moves the floating major, minor, and `latest` tags. Contributors must not hand-edit only one version field; run `npm run version:verify` and the version-parity tests before release.

---

## Antigravity Skill & Plugin

Critique is packaged natively as an Antigravity skill and plugin, allowing autonomous agents to run quality gate reviews, inspect changes, and proactively generate conventional commit messages.

### Local Installation / Linking

Link Critique directly into your local Antigravity environment (`~/.gemini/config/`):

```bash
# Link as a standalone skill (~/.gemini/config/skills/critique)
npm run link:skill

# OR link as a full plugin (~/.gemini/config/plugins/critique)
npm run link:plugin
```

### Usage in Antigravity

Once linked, Antigravity agents can invoke Critique automatically or via slash commands:

- **Natural Language**: Simply ask the agent:
  - *"Run critique on my changes"*
  - *"Review this PR using critique"*
  - *"Check uncommitted changes with critique"*
- **Slash Command**: Run the `/critique` command directly:
  ```bash
  /critique
  /critique --staged
  /critique --base origin/main
  /critique --commit HEAD~1..HEAD
  /critique --pr 42
  ```

---

## License

MIT © [Alvin Jorrel Pascual](https://github.com/ajxcodes)

