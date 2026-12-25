import { describe, test, expect } from 'vitest';
import {
  runCritiqueEngine,
  buildCritiquePrompt
} from '../../src/application/run-critique';
import { CommandExecutorPort } from '../../src/ports/command-executor';
import {
  DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION,
  MSG_CLEAN_DIFF_REVIEW,
  MSG_DIFF_BUDGET_ALL_FILES_DEFERRED
} from '../../src/domain/constants';

function fileDiff(path: string, body: string): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1 +1 @@',
    body
  ].join('\n');
}

class MockExecutor implements CommandExecutorPort {
  public diffOutput: string = '';
  public executedCommands: string[] = [];

  public async execute(command: string): Promise<any> {
    this.executedCommands.push(command);
    return {
      exitCode: 0,
      stdout: this.diffOutput,
      stderr: ''
    };
  }
}

describe('buildCritiquePrompt Helper', () => {
  test('assembles prompt with diff, standards, and previous threads', () => {
    const prompt = buildCritiquePrompt(
      'diff --git a/a.ts b/a.ts\n+const x = 1;',
      '# Standard 1: No any types allowed.',
      JSON.stringify([{ threadId: 't1', body: 'Fix any type' }])
    );

    expect(prompt).toContain('Repository Standards & Guidelines to Enforce:');
    expect(prompt).toContain('No any types allowed.');
    expect(prompt).toContain('Unresolved previous AI review threads on this PR:');
    expect(prompt).toContain('Fix any type');
    expect(prompt).toContain('diff --git a/a.ts b/a.ts');
  });
});

describe('runCritiqueEngine Application Service', () => {
  test('returns bypassed report when bypass flag is true', async () => {
    const report = await runCritiqueEngine({ bypass: true });
    expect(report.bypassed).toBe(true);
    expect(report.summary).toContain('Bypassed by option');
  });

  test('returns empty report when diff is clean', async () => {
    const executor = new MockExecutor();
    executor.diffOutput = '';

    const report = await runCritiqueEngine(
      { env: { GEMINI_API_KEY: 'test-fake-key' } },
      { commandExecutor: executor }
    );

    expect(report.summary).toBe(MSG_CLEAN_DIFF_REVIEW);
    expect(report.findings.length).toBe(0);
    expect(report.isPassing()).toBe(true);
  });

  test('queries Gemini and returns parsed report', async () => {
    const executor = new MockExecutor();
    executor.diffOutput = 'diff --git a/index.ts b/index.ts\n+const hello = "world";';

    const mockResponsePayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  summary: 'Added greeting constant.',
                  confidenceLevel: 'High',
                  confidenceExplanation: 'Straightforward variable declaration.',
                  comments: [
                    {
                      path: 'index.ts',
                      line: 1,
                      severity: 'info',
                      body: 'Consider exporting greeting function instead.'
                    }
                  ]
                })
              }
            ]
          }
        }
      ]
    };

    const mockFetch = async () =>
      new Response(JSON.stringify(mockResponsePayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });

    const report = await runCritiqueEngine(
      { staged: true, env: { GEMINI_API_KEY: 'test-fake-key' } },
      { commandExecutor: executor, fetchFn: mockFetch as any }
    );

    expect(report.summary).toBe('Added greeting constant.');
    expect(report.confidence.isHigh()).toBe(true);
    expect(report.findings.length).toBe(1);
    expect(report.findings[0].severity).toBe('info');
    expect(report.isPassing()).toBe(true);
  });

  test('forwards commitRange to DiffProvider', async () => {
    const executor = new MockExecutor();
    executor.diffOutput = '';

    await runCritiqueEngine(
      { commitRange: 'HEAD~1..HEAD', env: { GEMINI_API_KEY: 'test-fake-key' } },
      { commandExecutor: executor }
    );

    expect(executor.executedCommands[0]).toContain('git diff HEAD~1..HEAD -- .');
  });

  test('rejects malformed commitRange before querying Gemini', async () => {
    await expect(runCritiqueEngine({ commitRange: '..' })).rejects.toThrow(/commitRange/);
  });

  test('sends canonical prompt with severity rubric to Gemini', async () => {
    const executor = new MockExecutor();
    executor.diffOutput = 'diff --git a/a.ts b/a.ts\n+const x = 1;';

    let capturedBody: string | undefined;

    const mockResponsePayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  summary: 'Added a constant.',
                  confidenceLevel: 'High',
                  confidenceExplanation: 'Simple change.',
                  resolvedThreads: [],
                  comments: []
                })
              }
            ]
          }
        }
      ]
    };

    const mockFetch = async (_url: string, init?: RequestInit) => {
      capturedBody = init?.body as string;
      return new Response(JSON.stringify(mockResponsePayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    };

    await runCritiqueEngine(
      { staged: true, env: { GEMINI_API_KEY: 'test-fake-key' } },
      { commandExecutor: executor, fetchFn: mockFetch as any }
    );

    expect(capturedBody).toBeDefined();
    const requestBody = JSON.parse(capturedBody as string);
    const prompt = requestBody.contents[0].parts[0].text as string;

    expect(prompt.startsWith(DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION)).toBe(true);
    expect(prompt).toMatch(/Severity describes the impact of a real defect/i);
    expect(prompt).toMatch(/affirmations and confirmations/i);
    expect(prompt).toMatch(/never emit an affirmation or confirmation as a blocking severity/i);
  });

  test('attaches diff provenance to parsed and empty reports', async () => {
    const executor = new MockExecutor();
    executor.diffOutput = 'diff --git a/index.ts b/index.ts\n+const hello = "world";';

    const mockResponsePayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  summary: 'Added greeting constant.',
                  confidenceLevel: 'High',
                  confidenceExplanation: 'Straightforward change.',
                  comments: []
                })
              }
            ]
          }
        }
      ]
    };
    const mockFetch = async () =>
      new Response(JSON.stringify(mockResponsePayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });

    const parsedReport = await runCritiqueEngine(
      { staged: true, env: { GEMINI_API_KEY: 'test-fake-key' } },
      { commandExecutor: executor, fetchFn: mockFetch as any }
    );
    expect(parsedReport.provenance).toBeDefined();
    expect(parsedReport.provenance?.mode).toBe('staged');
    expect(parsedReport.provenance?.includeUntracked).toBe(false);

    const emptyExecutor = new MockExecutor();
    emptyExecutor.diffOutput = '';
    const emptyReport = await runCritiqueEngine(
      { env: { GEMINI_API_KEY: 'test-fake-key' } },
      { commandExecutor: emptyExecutor }
    );
    expect(emptyReport.summary).toBe(MSG_CLEAN_DIFF_REVIEW);
    expect(emptyReport.provenance).toBeDefined();
    expect(emptyReport.provenance?.mode).toBe('working-tree');
  });

  test('includes reviewed diff scope in the critique prompt', async () => {
    const executor = new MockExecutor();
    executor.diffOutput = 'diff --git a/a.ts b/a.ts\n+const x = 1;';

    let capturedBody: string | undefined;
    const mockResponsePayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  summary: 'Added a constant.',
                  confidenceLevel: 'High',
                  confidenceExplanation: 'Simple change.',
                  resolvedThreads: [],
                  comments: []
                })
              }
            ]
          }
        }
      ]
    };
    const mockFetch = async (_url: string, init?: RequestInit) => {
      capturedBody = init?.body as string;
      return new Response(JSON.stringify(mockResponsePayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    };

    await runCritiqueEngine(
      { staged: true, env: { GEMINI_API_KEY: 'test-fake-key' } },
      { commandExecutor: executor, fetchFn: mockFetch as any }
    );

    expect(capturedBody).toBeDefined();
    const requestBody = JSON.parse(capturedBody as string);
    const prompt = requestBody.contents[0].parts[0].text as string;

    expect(prompt.startsWith(DEFAULT_CRITIQUE_SYSTEM_INSTRUCTION)).toBe(true);
    expect(prompt).toContain('Reviewed diff scope:');
    expect(prompt).toContain('mode=staged');
    expect(prompt).toContain('includeUntracked=false');
  });

  test('reduces confidence and reports omitted files for partial diff coverage', async () => {
    const executor = new MockExecutor();
    const small = fileDiff('src/small.ts', '+const small = 1;');
    const omitted = fileDiff(
      'src/omitted.ts',
      `+const secretOmittedBody = 'DO_NOT_SEND_ME_${'q'.repeat(300)}';`
    );
    const tail = fileDiff('src/tail.ts', '+const tail = 3;');
    executor.diffOutput = [small, omitted, tail].join('\n');

    let capturedBody: string | undefined;
    const mockResponsePayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  summary: 'Partial review summary',
                  confidenceLevel: 'High',
                  confidenceExplanation: 'Simple change.',
                  resolvedThreads: [],
                  comments: []
                })
              }
            ]
          }
        }
      ]
    };
    const mockFetch = async (_url: string, init?: RequestInit) => {
      capturedBody = init?.body as string;
      return new Response(JSON.stringify(mockResponsePayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    };

    const report = await runCritiqueEngine(
      {
        staged: true,
        env: { GEMINI_API_KEY: 'test-fake-key' },
        maxDiffChars: 5000,
        maxFileDiffChars: 250
      },
      { commandExecutor: executor, fetchFn: mockFetch as any }
    );

    expect(capturedBody).toBeDefined();
    const requestBody = JSON.parse(capturedBody as string);
    const prompt = requestBody.contents[0].parts[0].text as string;

    expect(prompt).toContain('Diff coverage: Partial');
    expect(prompt).toContain('Omitted files');
    expect(prompt).toContain('src/omitted.ts');
    expect(prompt).toContain('exceeds-file-budget');
    expect(prompt).not.toContain('DO_NOT_SEND_ME');

    expect(report.confidence.level).toBe('Medium');
    expect(report.diagnosticMessage).toContain('src/omitted.ts');
    expect(report.diagnosticMessage).toContain('exceeds-file-budget');
    expect(report.coverage?.isPartial()).toBe(true);
    const reportJson = report.toJSON();
    expect((reportJson.coverage as Record<string, unknown>).status).toBe('partial');
  });

  test('returns low-confidence notice without calling Gemini when every file is deferred', async () => {
    const executor = new MockExecutor();
    const first = fileDiff('src/first.ts', `+const first = '${'a'.repeat(300)}';`);
    const second = fileDiff('src/second.ts', `+const second = '${'b'.repeat(300)}';`);
    executor.diffOutput = [first, second].join('\n');

    let fetchCalled = false;
    const mockFetch = async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    };

    const report = await runCritiqueEngine(
      {
        staged: true,
        env: { GEMINI_API_KEY: 'test-fake-key' },
        maxDiffChars: 5000,
        maxFileDiffChars: 100
      },
      { commandExecutor: executor, fetchFn: mockFetch as any }
    );

    expect(report.summary).toBe(MSG_DIFF_BUDGET_ALL_FILES_DEFERRED);
    expect(report.confidence.isLow()).toBe(true);
    expect(report.findings).toEqual([]);
    expect(report.coverage?.isPartial()).toBe(true);
    expect(report.coverage?.omittedFiles.map((file) => file.path)).toEqual([
      'src/first.ts',
      'src/second.ts'
    ]);
    expect(report.diagnosticMessage).toBeTruthy();
    expect(report.diagnosticMessage).toContain('Partial diff coverage');
    expect(fetchCalled).toBe(false);
  });
});
