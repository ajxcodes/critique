/**
 * critique - DiffProvider (Infrastructure Layer)
 *
 * Extracts git diffs across working trees, staged indices, base refs, and PRs via gh CLI.
 * Filters out large binaries/lockfiles and enforces size thresholds.
 */

import { CommandExecutorPort } from '../ports/command-executor';
import { ProcessCommandExecutor } from './process-command-executor';
import {
  COMMIT_RANGE_FIELD,
  COMMIT_RANGE_SEPARATOR,
  COMMIT_RANGE_SEPARATOR_THREE_DOT,
  DIFF_MODE_BASE,
  DIFF_MODE_COMMIT_RANGE,
  DIFF_MODE_PR,
  DIFF_MODE_STAGED,
  DIFF_MODE_WORKING_TREE,
  DIFF_SECTION_SEPARATOR,
  MSG_COMMIT_RANGE_GIT_FAILED
} from '../domain/constants';
import { validateCommitRange } from '../domain/commit-range';
import { applyDiffBudget, DiffBudget, resolveDiffBudget } from '../domain/diff-budget';
import { ValidationError } from '../domain/errors';
import { DiffCoverage } from '../domain/value-objects/diff-coverage';
import { DiffProvenance } from '../domain/value-objects/diff-provenance';

export interface DiffProviderOptions {
  readonly cwd?: string;
  readonly staged?: boolean;
  readonly baseRef?: string;
  readonly prNumber?: number;
  readonly maxChars?: number;
  readonly maxFileDiffChars?: number;
  readonly commitRange?: string;
}

export interface DiffWithProvenance {
  readonly diff: string;
  readonly provenance: DiffProvenance;
  readonly coverage?: DiffCoverage;
}

interface ParsedCommitRange {
  readonly left: string | null;
  readonly right: string;
}

interface PrMetadata {
  readonly baseRef: string | null;
  readonly headRef: string | null;
  readonly baseSha: string | null;
  readonly headSha: string | null;
}

const REGEX_SHA = /^[0-9a-f]{7,40}$/;

function isValidSha(value: unknown): value is string {
  return typeof value === 'string' && REGEX_SHA.test(value);
}

function parseCommitRangeSegments(raw: string): ParsedCommitRange {
  const threeDotIndex = raw.indexOf(COMMIT_RANGE_SEPARATOR_THREE_DOT);
  if (threeDotIndex !== -1) {
    return {
      left: raw.slice(0, threeDotIndex),
      right: raw.slice(threeDotIndex + COMMIT_RANGE_SEPARATOR_THREE_DOT.length)
    };
  }

  const twoDotIndex = raw.indexOf(COMMIT_RANGE_SEPARATOR);
  if (twoDotIndex !== -1) {
    return {
      left: raw.slice(0, twoDotIndex),
      right: raw.slice(twoDotIndex + COMMIT_RANGE_SEPARATOR.length)
    };
  }

  return { left: null, right: raw };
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
    return (await this.getDiffWithProvenance(options)).diff;
  }

  public async getDiffWithProvenance(
    options: DiffProviderOptions = {}
  ): Promise<DiffWithProvenance> {
    const cwd = options.cwd || process.cwd();
    const budget = resolveDiffBudget({
      maxDiffChars: options.maxChars,
      maxFileDiffChars: options.maxFileDiffChars
    });
    const commitRange =
      options.commitRange !== undefined ? validateCommitRange(options.commitRange) : undefined;

    // 1. If PR number provided, use GitHub CLI `gh pr diff <number>`
    if (options.prNumber) {
      const prRes = await this.executor.execute(`gh pr diff ${options.prNumber}`, { cwd });
      if (prRes.exitCode === 0 && prRes.stdout.trim()) {
        const metadata = await this.resolvePrMetadata(options.prNumber, cwd);
        const provenance = new DiffProvenance({
          mode: DIFF_MODE_PR,
          includeUntracked: false,
          baseRef: metadata.baseRef,
          baseSha: metadata.baseSha,
          headRef: metadata.headRef,
          headSha: metadata.headSha,
          prNumber: options.prNumber
        });
        return this.buildResult(prRes.stdout, provenance, budget);
      }
    }

    // 2. If staged flag passed
    if (options.staged) {
      const res = await this.executor.execute(`git diff --cached -- . ${EXCLUDE_FLAGS}`, { cwd });
      const headSha = await this.resolveRefSha('HEAD', cwd);
      const provenance = new DiffProvenance({
        mode: DIFF_MODE_STAGED,
        includeUntracked: false,
        baseRef: 'HEAD',
        baseSha: headSha,
        headRef: 'HEAD',
        headSha
      });
      return this.buildResult(res.stdout, provenance, budget);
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
      const segments = parseCommitRangeSegments(commitRange);
      const baseSha =
        segments.left !== null ? await this.resolveRefSha(segments.left, cwd) : null;
      const headSha = await this.resolveRefSha(segments.right, cwd);
      const provenance = new DiffProvenance({
        mode: DIFF_MODE_COMMIT_RANGE,
        includeUntracked: false,
        baseRef: segments.left,
        baseSha,
        headRef: segments.right,
        headSha,
        commitRange
      });
      return this.buildResult(res.stdout, provenance, budget);
    }

    // 4. If baseRef passed
    if (options.baseRef) {
      const res = await this.executor.execute(`git diff ${options.baseRef}...HEAD -- . ${EXCLUDE_FLAGS}`, { cwd });
      const baseSha = await this.resolveRefSha(options.baseRef, cwd);
      const headSha = await this.resolveRefSha('HEAD', cwd);
      const provenance = new DiffProvenance({
        mode: DIFF_MODE_BASE,
        includeUntracked: false,
        baseRef: options.baseRef,
        baseSha,
        headRef: 'HEAD',
        headSha
      });
      return this.buildResult(res.stdout, provenance, budget);
    }

    // 5. Default: check working tree diff (unstaged + staged + non-ignored untracked)
    const headRes = await this.executor.execute(`git diff HEAD -- . ${EXCLUDE_FLAGS}`, { cwd });
    const trackedDiff = headRes.stdout.trim();
    const untrackedDiff = (await this.collectUntrackedDiff(cwd)).trim();
    const workingTreeDiff = [trackedDiff, untrackedDiff].filter(Boolean).join('\n\n');
    if (workingTreeDiff) {
      const headSha = await this.resolveRefSha('HEAD', cwd);
      const provenance = new DiffProvenance({
        mode: DIFF_MODE_WORKING_TREE,
        includeUntracked: true,
        baseRef: 'HEAD',
        baseSha: headSha,
        headRef: 'HEAD',
        headSha
      });
      return this.buildResult(workingTreeDiff, provenance, budget);
    }

    // 6. Fallback to origin/main...HEAD
    const originMainRes = await this.executor.execute(`git diff origin/main...HEAD -- . ${EXCLUDE_FLAGS}`, { cwd });
    if (originMainRes.exitCode === 0 && originMainRes.stdout.trim()) {
      const provenance = await this.buildBaseProvenance('origin/main', cwd);
      return this.buildResult(originMainRes.stdout, provenance, budget);
    }

    // 7. Fallback to origin/master...HEAD
    const originMasterRes = await this.executor.execute(`git diff origin/master...HEAD -- . ${EXCLUDE_FLAGS}`, { cwd });
    if (originMasterRes.exitCode === 0 && originMasterRes.stdout.trim()) {
      const provenance = await this.buildBaseProvenance('origin/master', cwd);
      return this.buildResult(originMasterRes.stdout, provenance, budget);
    }

    const emptyHeadSha = await this.resolveRefSha('HEAD', cwd);
    return this.buildResult(
      '',
      new DiffProvenance({
        mode: DIFF_MODE_WORKING_TREE,
        includeUntracked: true,
        baseRef: 'HEAD',
        baseSha: emptyHeadSha,
        headRef: 'HEAD',
        headSha: emptyHeadSha
      }),
      budget
    );
  }

  private async buildBaseProvenance(baseRef: string, cwd: string): Promise<DiffProvenance> {
    const baseSha = await this.resolveRefSha(baseRef, cwd);
    const headSha = await this.resolveRefSha('HEAD', cwd);
    return new DiffProvenance({
      mode: DIFF_MODE_BASE,
      includeUntracked: false,
      baseRef,
      baseSha,
      headRef: 'HEAD',
      headSha
    });
  }

  private buildResult(
    diffBody: string,
    provenance: DiffProvenance,
    budget: DiffBudget
  ): DiffWithProvenance {
    const budgeted = applyDiffBudget(diffBody, budget);
    if (!budgeted.diff) {
      return { diff: '', provenance, coverage: budgeted.coverage };
    }
    return {
      diff: `${provenance.formatDiffHeader()}${DIFF_SECTION_SEPARATOR}${budgeted.diff}`,
      provenance,
      coverage: budgeted.coverage
    };
  }

  private async resolveRefSha(ref: string, cwd: string): Promise<string | null> {
    try {
      const res = await this.executor.execute(
        `git rev-parse --verify ${shellQuote(ref)}^{commit}`,
        { cwd }
      );
      if (res.exitCode !== 0) {
        return null;
      }
      const trimmed = res.stdout.trim();
      return isValidSha(trimmed) ? trimmed : null;
    } catch {
      return null;
    }
  }

  private async resolvePrMetadata(prNumber: number, cwd: string): Promise<PrMetadata> {
    const empty: PrMetadata = { baseRef: null, headRef: null, baseSha: null, headSha: null };
    try {
      const res = await this.executor.execute(
        `gh pr view ${prNumber} --json baseRefName,headRefName,baseRefOid,headRefOid`,
        { cwd }
      );
      if (res.exitCode !== 0 || !res.stdout.trim()) {
        return empty;
      }
      const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
      const baseRefName = parsed.baseRefName;
      const headRefName = parsed.headRefName;
      return {
        baseRef:
          typeof baseRefName === 'string' && baseRefName.trim() ? baseRefName : null,
        headRef:
          typeof headRefName === 'string' && headRefName.trim() ? headRefName : null,
        baseSha: isValidSha(parsed.baseRefOid) ? parsed.baseRefOid : null,
        headSha: isValidSha(parsed.headRefOid) ? parsed.headRefOid : null
      };
    } catch {
      return empty;
    }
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
}
