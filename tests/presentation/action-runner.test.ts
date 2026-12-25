import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import * as core from '@actions/core';
import { runGitHubAction } from '../../src/presentation/action-runner';
import { GeminiClient } from '../../src/infrastructure/gemini-client';
import { DiffProvider } from '../../src/infrastructure/diff-provider';
import { DiffProvenance } from '../../src/domain/value-objects/diff-provenance';
import { StandardsResolver } from '../../src/infrastructure/standards-resolver';
import { GitHubActionsAdapter } from '../../src/infrastructure/github-actions-adapter';

vi.mock('@actions/core');
vi.mock('@actions/github', () => ({
  context: {
    payload: {
      pull_request: {
        number: 42,
        base: { ref: 'main' }
      }
    },
    repo: {
      owner: 'ajxcodes',
      repo: 'critique'
    }
  }
}));
vi.mock('../../src/infrastructure/gemini-client');
vi.mock('../../src/infrastructure/diff-provider');
vi.mock('../../src/infrastructure/standards-resolver');
vi.mock('../../src/infrastructure/github-actions-adapter');

describe('runGitHubAction', () => {
  const inputs: Record<string, string> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(inputs)) {
      delete inputs[key];
    }

    vi.mocked(core.getInput).mockImplementation((name: string) => inputs[name] || '');

    // Default mock diff provider
    vi.mocked(DiffProvider.prototype.getDiff).mockResolvedValue(
      'diff --git a/test.ts b/test.ts\n+const x = 1;'
    );
    vi.mocked(DiffProvider.prototype.getDiffWithProvenance).mockResolvedValue(undefined as any);

    // Default mock standards resolver
    vi.mocked(StandardsResolver.prototype.resolve).mockReturnValue({
      content: '',
      path: null
    });

    // Default mock gh adapter
    vi.mocked(GitHubActionsAdapter.prototype.getUnresolvedThreads).mockResolvedValue([]);
    vi.mocked(GitHubActionsAdapter.prototype.getPullRequest).mockResolvedValue({
      title: 'Test PR',
      body: 'PR Body',
      headSha: 'abc1234',
      baseRef: 'main'
    });
    vi.mocked(GitHubActionsAdapter.prototype.createReviewComment).mockResolvedValue({ id: 1 } as any);
    vi.mocked(GitHubActionsAdapter.prototype.createIssueComment).mockResolvedValue({ id: 2 } as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const setupGeminiResponse = (comments: Array<{ path: string; line: number; severity: string; body: string }>) => {
    vi.mocked(GeminiClient.prototype.query).mockResolvedValue({
      text: JSON.stringify({
        summary: 'Review summary',
        confidenceLevel: 'High',
        confidenceExplanation: 'High confidence',
        resolvedThreads: [],
        comments
      }),
      modelUsed: 'gemini-2.5-pro'
    });
  };

  test('fail_on_severity: "error" fails step when error findings exist', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['fail_on_severity'] = 'error';

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'error', body: 'Syntax error' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).toHaveBeenCalledWith(
      "Critique review failed with 1 finding(s) meeting severity threshold 'error'."
    );
  });

  test('fail_on_severity: "error" fails step when critical findings exist', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['fail_on_severity'] = 'error';

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'critical', body: 'Critical vulnerability' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).toHaveBeenCalledWith(
      "Critique review failed with 1 finding(s) meeting severity threshold 'error'."
    );
  });

  test('fail_on_severity: "critical" does NOT fail when only warning or error findings exist', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['fail_on_severity'] = 'critical';

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'warning', body: 'Unused var' },
      { path: 'src/service.ts', line: 15, severity: 'error', body: 'Unhandled exception' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).not.toHaveBeenCalled();
  });

  test('fail_on_severity: "critical" fails step when critical findings exist', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['fail_on_severity'] = 'critical';

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'warning', body: 'Unused var' },
      { path: 'src/auth.ts', line: 20, severity: 'critical', body: 'Auth bypass' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).toHaveBeenCalledWith(
      "Critique review failed with 1 finding(s) meeting severity threshold 'critical'."
    );
  });

  test('fail_on_severity: "warning" fails step when warning findings exist', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['fail_on_severity'] = 'warning';

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'warning', body: 'Consider renaming' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).toHaveBeenCalledWith(
      "Critique review failed with 1 finding(s) meeting severity threshold 'warning'."
    );
  });

  test('fail_on_severity: "warning" includes breakdown when both errors and warnings exist', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['fail_on_severity'] = 'warning';

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'warning', body: 'Consider renaming' },
      { path: 'src/service.ts', line: 20, severity: 'error', body: 'Missing check' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).toHaveBeenCalledWith(
      "Critique review failed with 2 finding(s) meeting severity threshold 'warning' (1 error(s), 1 warning(s))."
    );
  });

  test('fail_on_severity: "none" passes even with critical/error findings', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['fail_on_severity'] = 'none';

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'critical', body: 'Critical vulnerability' },
      { path: 'src/index.ts', line: 12, severity: 'error', body: 'Error found' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).not.toHaveBeenCalled();
  });

  test('strict: "true" fails when blocking issues exist regardless of default fail_on_severity message', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['strict'] = 'true';
    inputs['fail_on_severity'] = 'none'; // strict takes precedence

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'error', body: 'Blocking error' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).toHaveBeenCalledWith(
      'Critique review failed with 1 blocking error(s).'
    );
  });

  test('fail_on_severity: invalid value fails action with validation error and skips Gemini', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['fail_on_severity'] = 'bogus';

    setupGeminiResponse([]);

    await runGitHubAction();

    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining("Validation failed for field 'failOnSeverity'")
    );
    expect(GeminiClient.prototype.query).not.toHaveBeenCalled();
  });

  test('defaults to fail_on_severity: "error" when input is omitted', async () => {
    inputs['gemini_api_key'] = 'fake-key';

    setupGeminiResponse([
      { path: 'src/index.ts', line: 10, severity: 'error', body: 'Standard error' }
    ]);

    await runGitHubAction();

    expect(core.setFailed).toHaveBeenCalledWith(
      "Critique review failed with 1 finding(s) meeting severity threshold 'error'."
    );
  });

  test('logs and exposes diff provenance as action output', async () => {
    inputs['gemini_api_key'] = 'fake-key';
    inputs['github_token'] = 'fake-token';

    const provenance = new DiffProvenance({
      mode: 'base',
      includeUntracked: false,
      baseRef: 'origin/main',
      baseSha: 'a'.repeat(40),
      headRef: 'HEAD',
      headSha: 'b'.repeat(40),
      commitRange: null,
      prNumber: null
    });
    vi.mocked(DiffProvider.prototype.getDiffWithProvenance).mockResolvedValue({
      diff: `${provenance.formatDiffHeader()}\n\ndiff --git a/test.ts b/test.ts\n+const x = 1;`,
      provenance
    });

    setupGeminiResponse([]);

    await runGitHubAction();

    expect(core.info).toHaveBeenCalledWith(expect.stringContaining('Diff provenance:'));
    const outputCall = vi
      .mocked(core.setOutput)
      .mock.calls.find(([key]) => key === 'diff_provenance');
    expect(outputCall).toBeDefined();
    const outputValue = outputCall?.[1] as string;
    expect(outputValue).toContain('"mode":"base"');
    expect(outputValue).toContain('"includeUntracked":false');
    expect(JSON.parse(outputValue).baseRef).toBe('origin/main');

    const summaryCall = vi
      .mocked(GitHubActionsAdapter.prototype.createIssueComment)
      .mock.calls.at(-1);
    expect(summaryCall?.[1]).toContain('- **Diff Scope**:');
  });

  test('emits diff_provenance output on clean-diff skip path', async () => {
    inputs['gemini_api_key'] = 'fake-key';

    const provenance = new DiffProvenance({
      mode: 'base',
      includeUntracked: false,
      baseRef: 'origin/main',
      baseSha: null,
      headRef: 'HEAD',
      headSha: null,
      commitRange: null,
      prNumber: null
    });
    vi.mocked(DiffProvider.prototype.getDiffWithProvenance).mockResolvedValue({
      diff: '',
      provenance
    });

    await runGitHubAction();

    expect(core.info).toHaveBeenCalledWith(expect.stringContaining('Diff provenance:'));
    const outputCall = vi
      .mocked(core.setOutput)
      .mock.calls.find(([key]) => key === 'diff_provenance');
    expect(outputCall).toBeDefined();
    const outputValue = outputCall?.[1] as string;
    expect(outputValue).toContain('"mode":"base"');
    expect(outputValue).toContain('"includeUntracked":false');
    expect(core.setOutput).toHaveBeenCalledWith(
      'summary',
      'No changes detected in diff. Review skipped.'
    );
  });
});
