import { describe, test, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';

const repoRoot = path.resolve(__dirname, '../..');
const actionYmlPath = path.join(repoRoot, 'action.yml');
const distPath = path.join(repoRoot, 'dist', 'index.js');
const verifyScript = path.join(repoRoot, 'scripts', 'verify-bundle.mjs');

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Prebuilt action bundle', () => {
  test('action.yml runs committed prebuilt bundle without npm ci or build', () => {
    const actionYml = fs.readFileSync(actionYmlPath, 'utf8');

    expect(actionYml).toContain('node "${{ github.action_path }}/dist/index.js"');
    expect(actionYml).toContain('actions/setup-node@v7');
    expect(actionYml).toMatch(/node-version:\s*24/);
    expect(actionYml).not.toMatch(/\bnpm\b/);
    expect(actionYml).toContain('id: run-critique');

    for (const key of [
      'summary',
      'confidence',
      'is_passing',
      'has_blocking_issues',
      'error_count',
      'warning_count',
      'diff_provenance',
      'diff_coverage'
    ]) {
      expect(actionYml).toContain(`steps.run-critique.outputs.${key}`);
    }
  });

  test('verify-bundle accepts committed bundle and rejects drifted fixture', () => {
    const ok = spawnSync(process.execPath, [verifyScript], {
      cwd: repoRoot,
      encoding: 'utf8'
    });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('Action bundle OK');

    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'critique-bundle-'));
    tempDirs.push(fixture);
    fs.mkdirSync(path.join(fixture, 'src'), { recursive: true });
    fs.mkdirSync(path.join(fixture, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(fixture, 'package.json'),
      `${JSON.stringify({ name: 'critique', version: '0.1.0' }, null, 2)}\n`
    );
    fs.writeFileSync(
      path.join(fixture, 'src', 'index.ts'),
      'export const value = 1;\n'
    );
    fs.writeFileSync(
      path.join(fixture, 'dist', 'index.js'),
      '// stale bundle that does not match source\n'
    );

    const drifted = spawnSync(process.execPath, [verifyScript, '--root', fixture], {
      cwd: repoRoot,
      encoding: 'utf8'
    });
    expect(drifted.status).not.toBe(0);
    expect(drifted.stderr).toContain('does not match');
  });

  test('committed action bundle exists and passes Node syntax check', () => {
    expect(fs.existsSync(distPath)).toBe(true);

    const syntax = spawnSync(process.execPath, ['--check', distPath], {
      cwd: repoRoot,
      encoding: 'utf8'
    });
    expect(syntax.status).toBe(0);

    const contents = fs.readFileSync(distPath, 'utf8');
    expect(contents).toContain('GITHUB_ACTIONS');
    expect(contents).toContain('runGitHubAction');
  });

  test('CI verifies bundle drift and release workflows publish the action bundle', () => {
    const ci = fs.readFileSync(
      path.join(repoRoot, '.github', 'workflows', 'ci.yml'),
      'utf8'
    );
    const release = fs.readFileSync(
      path.join(repoRoot, '.github', 'workflows', 'release.yml'),
      'utf8'
    );

    expect(ci).toContain('npm run verify:bundle');
    expect(release).toContain('npm run verify:bundle');
    expect(ci).toContain('dist/index.js');
    expect(ci).toContain('dist/index.js.sha256');
    expect(release).toContain('dist/index.js');
    expect(release).toContain('dist/index.js.sha256');

    const tagStart = ci.indexOf('\n  tag:');
    const releaseStart = ci.indexOf('\n  release:');
    expect(tagStart).toBeGreaterThan(-1);
    expect(releaseStart).toBeGreaterThan(tagStart);
    const tagJob = ci.slice(tagStart, releaseStart);
    const installIndex = tagJob.indexOf('npm ci');
    const prepareIndex = tagJob.indexOf('release-version.mjs prepare');
    expect(installIndex).toBeGreaterThan(-1);
    expect(prepareIndex).toBeGreaterThan(-1);
    expect(installIndex).toBeLessThan(prepareIndex);
  });

  test('README documents prebuilt distribution model and local rebuild', () => {
    const readme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
    const pkg = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')
    );

    expect(readme).toMatch(/prebuilt/i);
    expect(readme).toContain('dist/index.js');
    expect(readme).toContain('npm run build');
    expect(readme).toContain('npm run verify:bundle');
    expect(readme).toContain(`ajxcodes/critique@v${pkg.version}`);
  });
});
