import { describe, test, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { printHelp } from '../../src/presentation/critique-cli';

const repoRoot = path.resolve(__dirname, '../..');

function readRepoFile(...segments: string[]): string {
  return fs.readFileSync(path.join(repoRoot, ...segments), 'utf8');
}

function parseActionInputs(actionYaml: string): Set<string> {
  const inputs = new Set<string>();
  let section: string | null = null;
  for (const line of actionYaml.split('\n')) {
    if (line === 'inputs:') {
      section = 'inputs';
      continue;
    }
    if (line === 'outputs:') {
      section = 'outputs';
      continue;
    }
    if (line === 'runs:') {
      section = null;
      continue;
    }
    if (section !== 'inputs') {
      continue;
    }
    const match = line.match(/^  ([a-z_]+):$/);
    if (match) {
      inputs.add(match[1]);
    }
  }
  return inputs;
}

function parseActionManifest(actionYaml: string): {
  inputs: Map<string, string | undefined>;
  outputs: string[];
} {
  const inputs = new Map<string, string | undefined>();
  const outputs: string[] = [];
  let section: 'inputs' | 'outputs' | null = null;
  let current: string | null = null;
  for (const line of actionYaml.split('\n')) {
    if (line === 'inputs:') {
      section = 'inputs';
      current = null;
      continue;
    }
    if (line === 'outputs:') {
      section = 'outputs';
      current = null;
      continue;
    }
    if (line === 'runs:') {
      section = null;
      current = null;
      continue;
    }
    if (!section) {
      continue;
    }
    const keyMatch = line.match(/^  ([a-z_]+):$/);
    if (keyMatch) {
      current = keyMatch[1];
      if (section === 'inputs') {
        inputs.set(current, undefined);
      } else {
        outputs.push(current);
      }
      continue;
    }
    if (section === 'inputs' && current) {
      const defMatch = line.match(/^    default:\s*'?([^'\n]+)'?\s*$/);
      if (defMatch) {
        inputs.set(current, defMatch[1]);
      }
    }
  }
  return { inputs, outputs };
}

describe('Documentation surface parity', () => {
  test('README action reference matches package.json version and uses current example inputs', () => {
    const pkg = JSON.parse(readRepoFile('package.json')) as { version: string };
    const readme = readRepoFile('README.md');
    const actionYml = readRepoFile('action.yml');

    const refs = [...readme.matchAll(/ajxcodes\/critique@v([0-9][^\s`)]*)/g)].map(
      (match) => match[1]
    );
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(ref).toBe(pkg.version);
    }

    const workflow = readme.match(/```yaml\n([\s\S]*?)```/);
    expect(workflow).not.toBeNull();
    const workflowBody = workflow ? workflow[1] : '';
    expect(workflowBody).toContain(`uses: ajxcodes/critique@v${pkg.version}`);
    expect(workflowBody).toContain('fail_on_severity: error');

    const inputNames = parseActionInputs(actionYml);
    let inWith = false;
    for (const line of workflowBody.split('\n')) {
      if (/^\s+with:\s*$/.test(line)) {
        inWith = true;
        continue;
      }
      if (!inWith || !line.trim()) {
        continue;
      }
      const indent = line.match(/^\s*/)?.[0].length ?? 0;
      if (indent <= 8) {
        inWith = false;
        continue;
      }
      const match = line.match(/^\s+([a-z_]+):/);
      if (match) {
        expect(inputNames.has(match[1])).toBe(true);
      }
    }
  });

  test('every CLI flag from printHelp is documented in README and SKILL.md', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      printHelp();
    } finally {
      const calls = logSpy.mock.calls;
      logSpy.mockRestore();
      const helpText = calls.map((call) => call.join(' ')).join('\n');
      const optionLines = helpText
        .split('\n')
        .filter((line) => /^\s+(?:-[a-z],\s+)?--[a-z][a-z-]*/.test(line));

      const flags = new Set<string>();
      const aliases = new Set<string>();
      for (const line of optionLines) {
        for (const match of line.matchAll(/--[a-z][a-z-]*/g)) {
          flags.add(match[0]);
        }
        const alias = line.match(/^\s+-([a-z]),\s+--/);
        if (alias) {
          aliases.add(`-${alias[1]}`);
        }
      }

      for (const expectedFlag of [
        '--staged',
        '--base',
        '--pr',
        '--commit',
        '--standards',
        '--fail-on-severity',
        '--strict',
        '--json',
        '--timeout',
        '--max-diff-chars',
        '--max-file-diff-chars',
        '--version',
        '--help'
      ]) {
        expect(flags.has(expectedFlag)).toBe(true);
      }
      for (const expectedAlias of ['-s', '-b', '-p', '-c', '-v', '-h']) {
        expect(aliases.has(expectedAlias)).toBe(true);
      }

      const readme = readRepoFile('README.md');
      const skill = readRepoFile('skills', 'critique', 'SKILL.md');
      for (const flag of flags) {
        expect(readme).toContain(flag);
        expect(skill).toContain(flag);
      }
      for (const alias of aliases) {
        const pattern = new RegExp(`(?<![-\\w])${alias}(?![-\\w])`);
        expect(pattern.test(readme)).toBe(true);
        expect(pattern.test(skill)).toBe(true);
      }
    }
  });

  test('every action input and output from action.yml is documented in README with defaults', () => {
    const actionYml = readRepoFile('action.yml');
    const readmeLines = readRepoFile('README.md').split('\n');
    const { inputs, outputs } = parseActionManifest(actionYml);

    expect([...inputs.keys()]).toEqual([
      'gemini_api_key',
      'github_token',
      'base_ref',
      'standards_path',
      'post_inline_comments',
      'post_summary_comment',
      'update_pr_description',
      'bot_authors',
      'strict',
      'fail_on_severity',
      'max_diff_chars',
      'max_file_diff_chars'
    ]);
    expect(outputs).toEqual([
      'summary',
      'confidence',
      'is_passing',
      'has_blocking_issues',
      'error_count',
      'warning_count',
      'diff_provenance',
      'diff_coverage'
    ]);

    expect(inputs.get('post_inline_comments')).toBe('true');
    expect(inputs.get('post_summary_comment')).toBe('true');
    expect(inputs.get('update_pr_description')).toBe('false');
    expect(inputs.get('strict')).toBe('false');
    expect(inputs.get('fail_on_severity')).toBe('error');

    const findRow = (name: string): string | undefined => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp('^\\|\\s*`' + escaped + '`\\s*\\|');
      return readmeLines.find((line) => pattern.test(line));
    };

    for (const [name, defaultVal] of inputs) {
      const row = findRow(name);
      expect(row, `README missing action input ${name}`).toBeDefined();
      if (defaultVal && row) {
        expect(row).toContain('`' + defaultVal + '`');
      }
    }
    for (const name of outputs) {
      expect(findRow(name), `README missing action output ${name}`).toBeDefined();
    }
  });

  test('README documents release process and version-sync expectations', () => {
    const readme = readRepoFile('README.md');
    for (const token of [
      'scripts/release-version.mjs',
      'npm run version:sync',
      'npm run version:verify',
      'prepare',
      'package.json',
      'plugin.json',
      'package-lock.json',
      'README.md',
      'dist/index.js',
      'ajxcodes/critique@v<version>',
      '.github/workflows/ci.yml',
      '.github/workflows/release.yml'
    ]) {
      expect(readme).toContain(token);
    }
  });

  test('README documents Node 24 requirement, diff scope provenance, and untracked-file behavior', () => {
    const readme = readRepoFile('README.md');
    for (const token of [
      'Node.js 24',
      '>=24.0.0',
      'includeUntracked',
      '# Diff provenance:',
      '# Diff scope: working tree',
      'git ls-files --others --exclude-standard',
      'git diff --no-index -- /dev/null',
      'diff_provenance',
      'diff_coverage'
    ]) {
      expect(readme).toContain(token);
    }
  });
});
