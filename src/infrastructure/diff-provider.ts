/**
 * critique - DiffProvider (Infrastructure Layer)
 *
 * Extracts git diffs across working trees, staged indices, base refs, and PRs via gh CLI.
 * Filters out large binaries/lockfiles and enforces size thresholds.
 */

import { CommandExecutorPort } from '../ports/command-executor';
import { ProcessCommandExecutor } from './process-command-executor';
import {
  AI_REVIEWER_MAX_DIFF_CHARS,
  COMMIT_RANGE_FIELD,
  DIFF_HEADER_INCLUDE_UNTRACKED,
  MSG_COMMIT_RANGE_GIT_FAILED
} from '../domain/constants';
import { validateCommitRange } from '../domain/commit-range';
import { ValidationError } from '../domain/errors';

export interface DiffProviderOptions {
  readonly cwd?: string;
  readonly staged?: boolean;
  readonly baseRef?: string;
  readonly prNumber?: number;
  readonly maxChars?: number;
  readonly commitRange?: string;
}

const EXCLUDE_PATHSPECS = [
  '*.lock',
  '*-lock.json',
  '*.lockb',
  '*.png',
  '*.jpg',
  '*.svg',
  '*.jar',
  '*.bin',
  '*.map'
] as const;

const EXCLUDE_FLAGS = EXCLUDE_PATHSPECS.map((pattern) => `':(exclude)${pattern}'`).join(' ');

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export class DiffProvider {
  private readonly executor: CommandExecutorPort;

  constructor(executor: CommandExecutorPort = new ProcessCommandExecutor()) {
    this.executor = executor;
  }

  public async getDiff(options: DiffProviderOptions = {}): Promise<string> {
    const cwd = options.cwd || process.cwd();
    const maxChars = options.maxChars || AI_REVIEWER_MAX_DIFF_CHARS;
    const commitRange =
      options.commitRange !== undefined ? validateCommitRange(options.commitRange) : undefined;

    // 1. If PR number provided, use GitHub CLI `gh pr diff <number>`
    if (options.prNumber) {
      const prRes = await this.executor.execute(`gh pr diff ${options.prNumber}`, { cwd });
      if (prRes.exitCode === 0 && prRes.stdout.trim()) {
        return this.truncate(prRes.stdout, maxChars);
      }
    }

    // 2. If staged flag passed
    if (options.staged) {
      const res = await this.executor.execute(`git diff --cached -- . ${EXCLUDE_FLAGS}`, { cwd });
      return this.truncate(res.stdout, maxChars);
    }

    // 3. If explicit commit range passed
    if (commitRange) {
      const res = await this.executor.execute(`git diff ${commitRange} -- . ${EXCLUDE_FLAGS}`, { cwd });
      if (res.exitCode !== 0) {
        const stderr = res.stderr.trim();
        throw new ValidationError(
          COMMIT_RANGE_FIELD,
          commitRange,
          stderr ? `${MSG_COMMIT_RANGE_GIT_FAILED} ${stderr}` : MSG_COMMIT_RANGE_GIT_FAILED
        );
      }
      return this.truncate(res.stdout, maxChars);
    }

    // 4. If baseRef passed
    if (options.baseRef) {
      const res = await this.executor.execute(`git diff ${options.baseRef}...HEAD -- . ${EXCLUDE_FLAGS}`, { cwd });
      return this.truncate(res.stdout, maxChars);
    }

    // 5. Default: check working tree diff (unstaged + staged + non-ignored untracked)
    const headRes = await this.executor.execute(`git diff HEAD -- . ${EXCLUDE_FLAGS}`, { cwd });
    const trackedDiff = headRes.stdout.trim();
    const untrackedDiff = (await this.collectUntrackedDiff(cwd)).trim();
    const workingTreeDiff = [trackedDiff, untrackedDiff].filter(Boolean).join('\n\n');
    if (workingTreeDiff) {
      return this.truncate(`${DIFF_HEADER_INCLUDE_UNTRACKED}\n\n${workingTreeDiff}`, maxChars);
    }

    // 6. Fallback to origin/main...HEAD
    const originMainRes = await this.executor.execute(`git diff origin/main...HEAD -- . ${EXCLUDE_FLAGS}`, { cwd });
    if (originMainRes.exitCode === 0 && originMainRes.stdout.trim()) {
      return this.truncate(originMainRes.stdout, maxChars);
    }

    // 7. Fallback to origin/master...HEAD
    const originMasterRes = await this.executor.execute(`git diff origin/master...HEAD -- . ${EXCLUDE_FLAGS}`, { cwd });
    if (originMasterRes.exitCode === 0 && originMasterRes.stdout.trim()) {
      return this.truncate(originMasterRes.stdout, maxChars);
    }

    return '';
  }

  private async collectUntrackedDiff(cwd: string): Promise<string> {
    const listRes = await this.executor.execute(
      `git ls-files --others --exclude-standard -z -- . ${EXCLUDE_FLAGS}`,
      { cwd }
    );
    if (listRes.exitCode !== 0 || !listRes.stdout) {
      return '';
    }

    const files = listRes.stdout.split('\0').filter((entry) => entry.length > 0);
    const chunks: string[] = [];
    for (const file of files) {
      const fileRes = await this.executor.execute(
        `git diff --no-index -- /dev/null ${shellQuote(file)}`,
        { cwd }
      );
      if ((fileRes.exitCode === 0 || fileRes.exitCode === 1) && fileRes.stdout.trim()) {
        chunks.push(fileRes.stdout.trim());
      }
    }
    return chunks.join('\n\n');
  }

  private truncate(diffText: string, maxChars: number): string {
    const trimmed = diffText.trim();
    if (trimmed.length > maxChars) {
      return `${trimmed.substring(0, maxChars)}\n\n[Diff truncated due to size limit of ${maxChars} chars]`;
    }
    return trimmed;
  }
}
