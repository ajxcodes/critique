import { describe, test, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const { runCritiqueEngineMock } = vi.hoisted(() => ({ runCritiqueEngineMock: vi.fn() }));

vi.mock('../../src/application/run-critique', () => ({
  runCritiqueEngine: runCritiqueEngineMock
}));

import {
  parseCliArguments,
  printHelp,
  runCritiqueCli
} from '../../src/presentation/critique-cli';
import { CRITIQUE_VERSION } from '../../src/domain/constants';
import { ValidationError } from '../../src/domain/errors';

const rootDir = path.resolve(__dirname, '../../');

describe('Critique CLI Argument Parsing', () => {
  test('parses default empty arguments', () => {
    const parsed = parseCliArguments(['node', 'critique']);
    expect(parsed.staged).toBe(false);
    expect(parsed.baseRef).toBeUndefined();
    expect(parsed.prNumber).toBeUndefined();
    expect(parsed.json).toBe(false);
    expect(parsed.strict).toBe(false);
    expect(parsed.help).toBe(false);
    expect(parsed.version).toBe(false);
  });

  test('parses --staged and -s flags', () => {
    const parsedLong = parseCliArguments(['node', 'critique', '--staged']);
    expect(parsedLong.staged).toBe(true);

    const parsedShort = parseCliArguments(['node', 'critique', '-s']);
    expect(parsedShort.staged).toBe(true);
  });

  test('parses --base and -b flags', () => {
    const parsedLong = parseCliArguments(['node', 'critique', '--base', 'origin/main']);
    expect(parsedLong.baseRef).toBe('origin/main');

    const parsedShort = parseCliArguments(['node', 'critique', '-b', 'HEAD~1']);
    expect(parsedShort.baseRef).toBe('HEAD~1');
  });

  test('parses --pr and -p flags', () => {
    const parsedLong = parseCliArguments(['node', 'critique', '--pr', '74']);
    expect(parsedLong.prNumber).toBe(74);

    const parsedShort = parseCliArguments(['node', 'critique', '-p', '100']);
    expect(parsedShort.prNumber).toBe(100);
  });

  test('parses --commit, --standards, --strict, --timeout, and --json flags', () => {
    const parsed = parseCliArguments([
      'node',
      'critique',
      '--commit',
      'abc..def',
      '--standards',
      'custom.md',
      '--strict',
      '--timeout',
      '45000',
      '--json'
    ]);

    expect(parsed.commitRange).toBe('abc..def');
    expect(parsed.standardsPath).toBe('custom.md');
    expect(parsed.strict).toBe(true);
    expect(parsed.timeoutMs).toBe(45000);
    expect(parsed.json).toBe(true);
  });

  test('parses -c shorthand into commitRange', () => {
    const parsed = parseCliArguments(['node', 'critique', '-c', 'HEAD~1..HEAD']);
    expect(parsed.commitRange).toBe('HEAD~1..HEAD');
  });

  test('rejects missing, empty, flag-like, and malformed commit ranges', () => {
    expect(() => parseCliArguments(['node', 'critique', '--commit'])).toThrow(/commitRange/);
    expect(() => parseCliArguments(['node', 'critique', '--commit', ''])).toThrow(/commitRange/);
    expect(() => parseCliArguments(['node', 'critique', '--commit', '--staged'])).toThrow(/commitRange/);
    expect(() => parseCliArguments(['node', 'critique', '-c', '..'])).toThrow(/commitRange/);
  });

  test('help and docs document --commit/-c range behavior', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    printHelp();
    const helpOutput = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
    logSpy.mockRestore();
    const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf-8');
    const skill = fs.readFileSync(path.join(rootDir, 'skills', 'critique', 'SKILL.md'), 'utf-8');
    const plugin = JSON.parse(fs.readFileSync(path.join(rootDir, 'plugin.json'), 'utf-8'));

    expect(helpOutput).toContain('-c, --commit <range>');
    expect(readme).toContain('critique --commit HEAD~1..HEAD');
    expect(skill).toContain('--commit <range>');
    expect(plugin.commands.critique.usage).toContain('--commit <range>');
  });

  test('help text, README, skill, and plugin usage document --fail-on-severity', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    printHelp();
    const helpOutput = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
    logSpy.mockRestore();
    const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf-8');
    const skill = fs.readFileSync(path.join(rootDir, 'skills', 'critique', 'SKILL.md'), 'utf-8');
    const plugin = JSON.parse(fs.readFileSync(path.join(rootDir, 'plugin.json'), 'utf-8'));

    expect(helpOutput).toContain('--fail-on-severity <level>');
    expect(helpOutput).toContain('--strict');
    expect(readme).toContain('--fail-on-severity <level>');
    expect(skill).toContain('--fail-on-severity');
    expect(plugin.commands.critique.usage).toContain('--fail-on-severity');
  });

  test('parses --max-diff-chars and --max-file-diff-chars and rejects invalid values', async () => {
    const parsed = parseCliArguments([
      'node',
      'critique',
      '--max-diff-chars',
      '9999',
      '--max-file-diff-chars=1234'
    ]);
    expect(parsed.maxDiffChars).toBe(9999);
    expect(parsed.maxFileDiffChars).toBe(1234);

    const parsedEquals = parseCliArguments(['node', 'critique', '--max-diff-chars=4321']);
    expect(parsedEquals.maxDiffChars).toBe(4321);

    for (const [flag, field] of [
      ['--max-diff-chars', 'maxDiffChars'],
      ['--max-file-diff-chars', 'maxFileDiffChars']
    ] as const) {
      for (const args of [
        ['node', 'critique', flag],
        ['node', 'critique', flag, ''],
        ['node', 'critique', flag, '0'],
        ['node', 'critique', flag, '-5'],
        ['node', 'critique', flag, 'abc'],
        ['node', 'critique', `${flag}=0`],
        ['node', 'critique', `${flag}=abc`]
      ]) {
        expect(() => parseCliArguments(args)).toThrow(ValidationError);
        expect(() => parseCliArguments(args)).toThrow(new RegExp(field));
      }
    }

    runCritiqueEngineMock.mockReset();
    runCritiqueEngineMock.mockResolvedValue({
      toJSON: () => ({ summary: 'ok' }),
      formatMarkdownReport: () => 'ok',
      hasBlockingIssues: () => false
    });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const exitCode = await runCritiqueCli([
      'node',
      'critique',
      '--max-diff-chars',
      '9999',
      '--max-file-diff-chars',
      '1234',
      '--json'
    ]);
    expect(exitCode).toBe(0);
    expect(runCritiqueEngineMock).toHaveBeenCalledWith(
      expect.objectContaining({ maxDiffChars: 9999, maxFileDiffChars: 1234 })
    );
    logSpy.mockRestore();
  });

  test('help text and README document configurable diff budgets', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    printHelp();
    const helpOutput = logSpy.mock.calls.map((call) => call.join(' ')).join('\n');
    logSpy.mockRestore();
    const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf-8');
    const skill = fs.readFileSync(path.join(rootDir, 'skills', 'critique', 'SKILL.md'), 'utf-8');
    const plugin = JSON.parse(fs.readFileSync(path.join(rootDir, 'plugin.json'), 'utf-8'));

    expect(helpOutput).toContain('--max-diff-chars <chars>');
    expect(helpOutput).toContain('--max-file-diff-chars <chars>');
    expect(readme).toContain('--max-diff-chars');
    expect(readme).toContain('--max-file-diff-chars');
    expect(readme).toContain('CRITIQUE_MAX_DIFF_CHARS');
    expect(readme).toContain('CRITIQUE_MAX_FILE_DIFF_CHARS');
    expect(skill).toContain('--max-diff-chars');
    expect(skill).toContain('--max-file-diff-chars');
    expect(plugin.commands.critique.usage).toContain('--max-diff-chars');
    expect(plugin.commands.critique.usage).toContain('--max-file-diff-chars');
  });

  test('parses --version and -v flags', () => {
    const parsedLong = parseCliArguments(['node', 'critique', '--version']);
    expect(parsedLong.version).toBe(true);

    const parsedShort = parseCliArguments(['node', 'critique', '-v']);
    expect(parsedShort.version).toBe(true);
  });

  test('parses --help and -h flags', () => {
    const parsedLong = parseCliArguments(['node', 'critique', '--help']);
    expect(parsedLong.help).toBe(true);

    const parsedShort = parseCliArguments(['node', 'critique', '-h']);
    expect(parsedShort.help).toBe(true);
  });

  test('printHelp executes without throwing', () => {
    expect(() => printHelp()).not.toThrow();
  });

  test('runCritiqueCli prints version and exits successfully with --version or -v', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const exitCodeLong = await runCritiqueCli(['node', 'critique', '--version']);
    expect(exitCodeLong).toBe(0);
    expect(logSpy).toHaveBeenCalledWith(`critique v${CRITIQUE_VERSION}`);

    logSpy.mockClear();

    const exitCodeShort = await runCritiqueCli(['node', 'critique', '-v']);
    expect(exitCodeShort).toBe(0);
    expect(logSpy).toHaveBeenCalledWith(`critique v${CRITIQUE_VERSION}`);

    logSpy.mockRestore();
  });
});
