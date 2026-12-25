import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, test, expect } from 'vitest';
import { DiffProvider } from '../../src/infrastructure/diff-provider';
import { ProcessCommandExecutor } from '../../src/infrastructure/process-command-executor';
import {
  DIFF_HEADER_INCLUDE_UNTRACKED,
  DIFF_OMIT_REASON_FILE_BUDGET,
  DIFF_OMIT_REASON_TOTAL_BUDGET
} from '../../src/domain/constants';
import { CommandExecutorPort, CommandExecutionResult } from '../../src/ports/command-executor';

class MockExecutor implements CommandExecutorPort {
  public executedCommands: string[] = [];
  public responseStdout: string = '';
  public exitCode: number = 0;

  public async execute(command: string): Promise<CommandExecutionResult> {
    this.executedCommands.push(command);
    return {
      exitCode: this.exitCode,
      stdout: this.responseStdout,
      stderr: ''
    };
  }
}

type CommandResponder = (command: string) => CommandExecutionResult;

class CommandAwareMockExecutor implements CommandExecutorPort {
  public executedCommands: string[] = [];
  private readonly responder: CommandResponder;

  constructor(responder: CommandResponder) {
    this.responder = responder;
  }

  public async execute(command: string): Promise<CommandExecutionResult> {
    this.executedCommands.push(command);
    return this.responder(command);
  }
}

function commandResult(stdout: string, exitCode = 0): CommandExecutionResult {
  return { exitCode, stdout, stderr: '' };
}

function createTempRepo(): string {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'critique-diff-'));
  execFileSync('git', ['init', '-q'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo });
  return repo;
}

describe('DiffProvider', () => {
  test('uses git diff --cached when staged option is true', async () => {
    const executor = new MockExecutor();
    executor.responseStdout = 'diff --git a/foo.ts b/foo.ts\n+const x = 1;';
    const provider = new DiffProvider(executor);

    const diff = await provider.getDiff({ staged: true });
    expect(diff).toContain('const x = 1;');
    expect(executor.executedCommands[0]).toContain('git diff --cached');
  });

  test('uses git diff <baseRef>...HEAD when baseRef is specified', async () => {
    const executor = new MockExecutor();
    executor.responseStdout = 'diff --git a/bar.ts b/bar.ts\n+const y = 2;';
    const provider = new DiffProvider(executor);

    const diff = await provider.getDiff({ baseRef: 'origin/main' });
    expect(diff).toContain('const y = 2;');
    expect(executor.executedCommands[0]).toContain('git diff origin/main...HEAD');
  });

  test('uses gh pr diff <number> when prNumber is specified', async () => {
    const executor = new MockExecutor();
    executor.responseStdout = 'diff --git a/pr.ts b/pr.ts\n+const z = 3;';
    const provider = new DiffProvider(executor);

    const diff = await provider.getDiff({ prNumber: 42 });
    expect(diff).toContain('const z = 3;');
    expect(executor.executedCommands[0]).toBe('gh pr diff 42');
  });

  test('uses git diff <commitRange> when commitRange is specified', async () => {
    const executor = new MockExecutor();
    executor.responseStdout = 'diff --git a/range.ts b/range.ts\n+const range = 1;';
    const provider = new DiffProvider(executor);

    const diff = await provider.getDiff({ commitRange: 'HEAD~1..HEAD' });
    expect(diff).toContain('const range = 1;');
    expect(executor.executedCommands[0]).toContain('git diff HEAD~1..HEAD -- .');
  });

  test('rejects invalid commit ranges without invoking git', async () => {
    const executor = new MockExecutor();
    const provider = new DiffProvider(executor);

    await expect(provider.getDiff({ commitRange: '' })).rejects.toThrow(/commitRange/);
    expect(executor.executedCommands).toHaveLength(0);
  });

  test('throws a clear error when git diff fails for a commit range', async () => {
    const executor = new MockExecutor();
    executor.exitCode = 1;
    const provider = new DiffProvider(executor);

    await expect(provider.getDiff({ commitRange: 'HEAD~1..HEAD' })).rejects.toThrow(/commitRange/);
  });

  test('budgets whole file sections when exceeding maxChars instead of slicing mid-hunk', async () => {
    const first = [
      'diff --git a/first.ts b/first.ts',
      '--- a/first.ts',
      '+++ b/first.ts',
      '@@ -1 +1 @@',
      '+const first = 1;'
    ].join('\n');
    const second = [
      'diff --git a/second.ts b/second.ts',
      '--- a/second.ts',
      '+++ b/second.ts',
      '@@ -1 +1 @@',
      '+const second = "OMITTED_SECOND_BODY";'
    ].join('\n');
    const executor = new MockExecutor();
    executor.responseStdout = [first, second].join('\n');
    const provider = new DiffProvider(executor);
    const maxChars = first.length + 1;

    const result = await provider.getDiffWithProvenance({ staged: true, maxChars });

    expect(result.diff.startsWith('# Diff provenance: mode=staged')).toBe(true);
    expect(result.diff).toContain(first);
    expect(result.diff).not.toContain('diff --git a/second.ts b/second.ts');
    expect(result.diff).not.toContain('OMITTED_SECOND_BODY');
    expect(result.diff).not.toContain('[Diff truncated due to size limit');
    expect(result.coverage).toBeDefined();
    expect(result.coverage?.isPartial()).toBe(true);
    expect(result.coverage?.includedFiles).toEqual(['first.ts']);
    expect(result.coverage?.omittedFiles).toEqual([
      { path: 'second.ts', reason: DIFF_OMIT_REASON_TOTAL_BUDGET, charCount: second.length }
    ]);

    const diff = await provider.getDiff({ staged: true, maxChars });
    expect(diff).toBe(result.diff);
  });

  test('reports partial coverage when a file exceeds maxFileDiffChars', async () => {
    const small = [
      'diff --git a/small.ts b/small.ts',
      '--- a/small.ts',
      '+++ b/small.ts',
      '@@ -1 +1 @@',
      '+const small = 1;'
    ].join('\n');
    const huge = [
      'diff --git a/huge.ts b/huge.ts',
      '--- a/huge.ts',
      '+++ b/huge.ts',
      '@@ -1 +1 @@',
      `+const huge = '${'z'.repeat(400)}';`
    ].join('\n');
    const tail = [
      'diff --git a/tail.ts b/tail.ts',
      '--- a/tail.ts',
      '+++ b/tail.ts',
      '@@ -1 +1 @@',
      '+const tail = 3;'
    ].join('\n');
    const executor = new MockExecutor();
    executor.responseStdout = [small, huge, tail].join('\n');
    const provider = new DiffProvider(executor);

    const result = await provider.getDiffWithProvenance({
      staged: true,
      maxChars: 10000,
      maxFileDiffChars: 150
    });

    expect(result.diff.startsWith('# Diff provenance: mode=staged')).toBe(true);
    expect(result.diff).toContain(small);
    expect(result.diff).toContain(tail);
    expect(result.diff).not.toContain('diff --git a/huge.ts b/huge.ts');
    expect(result.diff).not.toContain('zzzzzzzzzz');
    expect(result.coverage?.isPartial()).toBe(true);
    expect(result.coverage?.includedFiles).toEqual(['small.ts', 'tail.ts']);
    expect(result.coverage?.omittedFiles).toEqual([
      { path: 'huge.ts', reason: DIFF_OMIT_REASON_FILE_BUDGET, charCount: huge.length }
    ]);
  });

  test('includes tracked and untracked changes in the default working-tree diff', async () => {
    const executor = new CommandAwareMockExecutor((command) => {
      if (command.startsWith('git diff HEAD ')) {
        return commandResult(
          'diff --git a/tracked.ts b/tracked.ts\n+export const tracked = 2;'
        );
      }
      if (command.startsWith('git ls-files --others --exclude-standard -z')) {
        return commandResult('src/new.ts\0');
      }
      if (command.startsWith('git diff --no-index -- /dev/null')) {
        return commandResult(
          'diff --git a/dev/null b/src/new.ts\n+export const untrackedValue = 42;',
          1
        );
      }
      return commandResult('');
    });
    const provider = new DiffProvider(executor);

    const diff = await provider.getDiff();
    expect(diff).toContain('export const tracked = 2;');
    expect(diff).toContain('export const untrackedValue = 42;');
    expect(
      executor.executedCommands.some((command) =>
        command.includes('git ls-files --others --exclude-standard -z')
      )
    ).toBe(true);
    expect(executor.executedCommands).toContain("git diff --no-index -- /dev/null 'src/new.ts'");
    expect(executor.executedCommands.some((command) => command.startsWith('git add'))).toBe(false);
  });

  test('labels the default working-tree diff header with include-untracked mode', async () => {
    const executor = new CommandAwareMockExecutor((command) => {
      if (command.startsWith('git diff HEAD ')) {
        return commandResult('diff --git a/tracked.ts b/tracked.ts\n+const tracked = 1;');
      }
      if (command.startsWith('git ls-files --others --exclude-standard -z')) {
        return commandResult('docs/my file.md\0');
      }
      if (command.startsWith('git diff --no-index -- /dev/null')) {
        return commandResult(
          'diff --git a/dev/null b/docs/my file.md\n+hello',
          1
        );
      }
      return commandResult('');
    });
    const provider = new DiffProvider(executor);

    const diff = await provider.getDiff();
    expect(diff).toContain(DIFF_HEADER_INCLUDE_UNTRACKED);
    expect(diff).toContain('# Diff scope: working tree (include-untracked');
    expect(diff.indexOf(DIFF_HEADER_INCLUDE_UNTRACKED)).toBeLessThan(diff.indexOf('diff --git'));
    expect(
      executor.executedCommands.some((command) =>
        command.includes("git diff --no-index -- /dev/null 'docs/my file.md'")
      )
    ).toBe(true);
  });

  test('excludes ignored, lockfile, and binary untracked files from the default working-tree diff', async () => {
    const repo = createTempRepo();
    try {
      fs.writeFileSync(path.join(repo, '.gitignore'), 'secret.log\n');
      fs.writeFileSync(path.join(repo, 'tracked.ts'), 'export const tracked = 1;\n');
      execFileSync('git', ['add', '.gitignore', 'tracked.ts'], { cwd: repo });
      execFileSync('git', ['commit', '-qm', 'base'], { cwd: repo });

      fs.writeFileSync(path.join(repo, 'tracked.ts'), 'export const tracked = 2;\n');
      fs.mkdirSync(path.join(repo, 'src'));
      fs.writeFileSync(path.join(repo, 'src/new.ts'), 'export const untrackedValue = 42;\n');
      fs.writeFileSync(path.join(repo, 'secret.log'), 'ignored\n');
      fs.writeFileSync(path.join(repo, 'package-lock.json'), '{}\n');
      fs.writeFileSync(path.join(repo, 'pic.png'), 'not a real png\n');

      const provider = new DiffProvider(new ProcessCommandExecutor());
      const diff = await provider.getDiff({ cwd: repo });

      expect(diff).toContain('export const tracked = 2;');
      expect(diff).toContain('export const untrackedValue = 42;');
      expect(diff).toContain('include-untracked');
      expect(diff).not.toContain('secret.log');
      expect(diff).not.toContain('package-lock.json');
      expect(diff).not.toContain('pic.png');
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  test('leaves git status and index unchanged when collecting untracked diffs', async () => {
    const repo = createTempRepo();
    try {
      fs.writeFileSync(path.join(repo, '.gitignore'), 'secret.log\n');
      fs.writeFileSync(path.join(repo, 'tracked.ts'), 'export const tracked = 1;\n');
      execFileSync('git', ['add', '.gitignore', 'tracked.ts'], { cwd: repo });
      execFileSync('git', ['commit', '-qm', 'base'], { cwd: repo });

      fs.writeFileSync(path.join(repo, 'tracked.ts'), 'export const tracked = 2;\n');
      fs.mkdirSync(path.join(repo, 'src'));
      fs.writeFileSync(path.join(repo, 'src/new.ts'), 'export const untrackedValue = 42;\n');
      fs.writeFileSync(path.join(repo, 'secret.log'), 'ignored\n');

      const beforeStatus = execFileSync('git', ['status', '--porcelain'], {
        cwd: repo,
        encoding: 'utf8'
      });
      const beforeIndex = execFileSync('git', ['ls-files', '--stage'], {
        cwd: repo,
        encoding: 'utf8'
      });

      const provider = new DiffProvider(new ProcessCommandExecutor());
      const diff = await provider.getDiff({ cwd: repo });
      expect(diff).toContain('export const untrackedValue = 42;');

      const afterStatus = execFileSync('git', ['status', '--porcelain'], {
        cwd: repo,
        encoding: 'utf8'
      });
      const afterIndex = execFileSync('git', ['ls-files', '--stage'], {
        cwd: repo,
        encoding: 'utf8'
      });

      expect(afterStatus).toBe(beforeStatus);
      expect(afterIndex).toBe(beforeIndex);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  test('returns an empty diff without a header when no changes or untracked files exist', async () => {
    const executor = new MockExecutor();
    executor.responseStdout = '';
    const provider = new DiffProvider(executor);

    const diff = await provider.getDiff();
    expect(diff).toBe('');
    expect(diff).not.toContain('include-untracked');
  });

  test('includes an untracked-only file when there are no tracked working-tree changes', async () => {
    const executor = new CommandAwareMockExecutor((command) => {
      if (command.startsWith('git diff HEAD ')) {
        return commandResult('');
      }
      if (command.startsWith('git ls-files --others --exclude-standard -z')) {
        return commandResult('src/new.ts\0');
      }
      if (command.startsWith('git diff --no-index -- /dev/null')) {
        return commandResult(
          'diff --git a/dev/null b/src/new.ts\n+export const onlyUntracked = true;',
          1
        );
      }
      return commandResult('');
    });
    const provider = new DiffProvider(executor);

    const diff = await provider.getDiff();
    expect(diff).toContain('export const onlyUntracked = true;');
    expect(diff).toContain('include-untracked');
    expect(executor.executedCommands.some((command) => command.includes('origin/main'))).toBe(
      false
    );
  });

  test('getDiffWithProvenance reports working-tree mode with includeUntracked true and resolved head SHA', async () => {
    const repo = createTempRepo();
    try {
      fs.writeFileSync(path.join(repo, '.gitignore'), 'secret.log\n');
      fs.writeFileSync(path.join(repo, 'tracked.ts'), 'export const tracked = 1;\n');
      execFileSync('git', ['add', '.gitignore', 'tracked.ts'], { cwd: repo });
      execFileSync('git', ['commit', '-qm', 'base'], { cwd: repo });

      fs.writeFileSync(path.join(repo, 'tracked.ts'), 'export const tracked = 2;\n');
      fs.mkdirSync(path.join(repo, 'src'));
      fs.writeFileSync(path.join(repo, 'src/new.ts'), 'export const fresh = true;\n');

      const provider = new DiffProvider(new ProcessCommandExecutor());
      const result = await provider.getDiffWithProvenance({ cwd: repo });

      expect(result.provenance.mode).toBe('working-tree');
      expect(result.provenance.includeUntracked).toBe(true);
      expect(result.provenance.baseRef).toBe('HEAD');
      expect(result.provenance.headRef).toBe('HEAD');
      expect(result.provenance.headSha).toMatch(/^[0-9a-f]{40}$/);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  test('getDiffWithProvenance reports staged mode without untracked files', async () => {
    const repo = createTempRepo();
    try {
      fs.writeFileSync(path.join(repo, 'tracked.ts'), 'export const tracked = 1;\n');
      execFileSync('git', ['add', 'tracked.ts'], { cwd: repo });
      execFileSync('git', ['commit', '-qm', 'base'], { cwd: repo });

      fs.writeFileSync(path.join(repo, 'staged.ts'), 'export const staged = true;\n');
      execFileSync('git', ['add', 'staged.ts'], { cwd: repo });

      const provider = new DiffProvider(new ProcessCommandExecutor());
      const result = await provider.getDiffWithProvenance({ cwd: repo, staged: true });

      expect(result.provenance.mode).toBe('staged');
      expect(result.provenance.includeUntracked).toBe(false);
      expect(result.provenance.baseRef).toBe('HEAD');
      expect(result.diff).toContain('# Diff provenance: mode=staged');
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  test('getDiffWithProvenance reports base mode with base ref and resolved SHAs', async () => {
    const repo = createTempRepo();
    try {
      fs.writeFileSync(path.join(repo, 'base.ts'), 'export const base = 1;\n');
      execFileSync('git', ['add', 'base.ts'], { cwd: repo });
      execFileSync('git', ['commit', '-qm', 'base'], { cwd: repo });
      fs.writeFileSync(path.join(repo, 'head.ts'), 'export const head = 2;\n');
      execFileSync('git', ['add', 'head.ts'], { cwd: repo });
      execFileSync('git', ['commit', '-qm', 'head'], { cwd: repo });
      execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD~1'], { cwd: repo });

      const provider = new DiffProvider(new ProcessCommandExecutor());
      const result = await provider.getDiffWithProvenance({ cwd: repo, baseRef: 'origin/main' });

      expect(result.provenance.mode).toBe('base');
      expect(result.provenance.baseRef).toBe('origin/main');
      expect(result.provenance.headRef).toBe('HEAD');
      expect(result.provenance.baseSha).toMatch(/^[0-9a-f]{40}$/);
      expect(result.provenance.headSha).toMatch(/^[0-9a-f]{40}$/);
      expect(result.diff).toContain('# Diff provenance: mode=base');
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  test('getDiffWithProvenance reports commit-range mode with range and resolved SHAs', async () => {
    const repo = createTempRepo();
    try {
      fs.writeFileSync(path.join(repo, 'a.ts'), 'export const a = 1;\n');
      execFileSync('git', ['add', 'a.ts'], { cwd: repo });
      execFileSync('git', ['commit', '-qm', 'first'], { cwd: repo });
      fs.writeFileSync(path.join(repo, 'b.ts'), 'export const b = 2;\n');
      execFileSync('git', ['add', 'b.ts'], { cwd: repo });
      execFileSync('git', ['commit', '-qm', 'second'], { cwd: repo });

      const provider = new DiffProvider(new ProcessCommandExecutor());
      const result = await provider.getDiffWithProvenance({
        cwd: repo,
        commitRange: 'HEAD~1..HEAD'
      });

      expect(result.provenance.mode).toBe('commit-range');
      expect(result.provenance.commitRange).toBe('HEAD~1..HEAD');
      expect(result.provenance.baseRef).toBe('HEAD~1');
      expect(result.provenance.headRef).toBe('HEAD');
      expect(result.provenance.baseSha).toMatch(/^[0-9a-f]{40}$/);
      expect(result.provenance.headSha).toMatch(/^[0-9a-f]{40}$/);
      expect(result.provenance.includeUntracked).toBe(false);
      expect(result.diff).toContain('# Diff provenance: mode=commit-range');
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  test('getDiffWithProvenance reports pr mode with PR number and includeUntracked false', async () => {
    const baseSha = 'a'.repeat(40);
    const headSha = 'b'.repeat(40);
    const executor = new CommandAwareMockExecutor((command) => {
      if (command === 'gh pr diff 42') {
        return commandResult('diff --git a/pr.ts b/pr.ts\n+const z = 3;');
      }
      if (command.startsWith('gh pr view 42 --json')) {
        return commandResult(
          JSON.stringify({
            baseRefName: 'main',
            headRefName: 'feature/provenance',
            baseRefOid: baseSha,
            headRefOid: headSha
          })
        );
      }
      return commandResult('');
    });
    const provider = new DiffProvider(executor);

    const result = await provider.getDiffWithProvenance({ prNumber: 42 });

    expect(result.provenance.mode).toBe('pr');
    expect(result.provenance.prNumber).toBe(42);
    expect(result.provenance.includeUntracked).toBe(false);
    expect(executor.executedCommands[0]).toBe('gh pr diff 42');
    expect(result.provenance.baseRef).toBe('main');
    expect(result.provenance.headRef).toBe('feature/provenance');
    expect(result.provenance.baseSha).toBe(baseSha);
    expect(result.provenance.headSha).toBe(headSha);
  });

  test('prefixes every non-empty diff mode with a machine-readable provenance header', async () => {
    const body = 'diff --git a/file.ts b/file.ts\n+const value = 1;';
    const executor = new CommandAwareMockExecutor((command) => {
      if (command.startsWith('git diff ')) {
        return commandResult(body);
      }
      if (command.startsWith('gh pr diff ')) {
        return commandResult(body);
      }
      return commandResult('');
    });
    const provider = new DiffProvider(executor);

    const staged = await provider.getDiffWithProvenance({ staged: true });
    expect(staged.diff.startsWith('# Diff provenance: mode=staged')).toBe(true);
    expect(staged.diff.indexOf('# Diff provenance: mode=staged')).toBeLessThan(
      staged.diff.indexOf('diff --git')
    );

    const base = await provider.getDiffWithProvenance({ baseRef: 'origin/main' });
    expect(base.diff.startsWith('# Diff provenance: mode=base')).toBe(true);
    expect(base.diff.indexOf('# Diff provenance: mode=base')).toBeLessThan(
      base.diff.indexOf('diff --git')
    );

    const range = await provider.getDiffWithProvenance({ commitRange: 'HEAD~1..HEAD' });
    expect(range.diff.startsWith('# Diff provenance: mode=commit-range')).toBe(true);
    expect(range.diff.indexOf('# Diff provenance: mode=commit-range')).toBeLessThan(
      range.diff.indexOf('diff --git')
    );

    const pr = await provider.getDiffWithProvenance({ prNumber: 42 });
    expect(pr.diff.startsWith('# Diff provenance: mode=pr')).toBe(true);
    expect(pr.diff.indexOf('# Diff provenance: mode=pr')).toBeLessThan(
      pr.diff.indexOf('diff --git')
    );

    const working = await provider.getDiffWithProvenance();
    const lines = working.diff.split('\n');
    expect(lines[0]).toBe(DIFF_HEADER_INCLUDE_UNTRACKED);
    expect(lines[1].startsWith('# Diff provenance: mode=working-tree')).toBe(true);
    expect(working.diff.indexOf(DIFF_HEADER_INCLUDE_UNTRACKED)).toBeLessThan(
      working.diff.indexOf('diff --git')
    );
  });
});
