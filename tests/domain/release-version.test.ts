import { describe, test, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync, execFileSync } from 'child_process';

const rootDir = path.resolve(__dirname, '../..');
const releaseScript = path.join(rootDir, 'scripts', 'release-version.mjs');

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function git(dir: string, args: string[]): string {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
}

interface FixtureOptions {
  pluginVersion?: string;
  readmeVersion?: string;
  lockVersion?: string;
  tag?: string;
  tagAtHead?: boolean;
}

interface Fixture {
  dir: string;
  head: string;
}

function createFixture(version: string, options: FixtureOptions = {}): Fixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'critique-release-'));
  tempDirs.push(dir);

  const pluginVersion = options.pluginVersion ?? version;
  const readmeVersion = options.readmeVersion ?? version;
  const lockVersion = options.lockVersion ?? version;

  fs.writeFileSync(
    path.join(dir, 'package.json'),
    `${JSON.stringify({ name: 'critique', version }, null, 2)}\n`
  );
  fs.writeFileSync(
    path.join(dir, 'plugin.json'),
    `${JSON.stringify({ name: 'critique', version: pluginVersion }, null, 2)}\n`
  );
  fs.writeFileSync(
    path.join(dir, 'README.md'),
    `      - name: Run Critique Reviewer\n        uses: ajxcodes/critique@v${readmeVersion}\n`
  );
  fs.writeFileSync(
    path.join(dir, 'package-lock.json'),
    `${JSON.stringify(
      {
        name: 'critique',
        version: lockVersion,
        lockfileVersion: 3,
        packages: { '': { name: 'critique', version: lockVersion } }
      },
      null,
      2
    )}\n`
  );

  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.name', 'test']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['add', '.']);
  git(dir, ['commit', '-qm', 'init']);
  if (options.tag && !options.tagAtHead) {
    git(dir, ['tag', options.tag]);
    git(dir, ['commit', '--allow-empty', '-qm', 'follow-up']);
  }
  const head = git(dir, ['rev-parse', 'HEAD']);
  if (options.tag && options.tagAtHead) {
    git(dir, ['tag', options.tag]);
  }

  return { dir, head };
}

function runScript(args: string[], cwd: string = rootDir) {
  return spawnSync(process.execPath, [releaseScript, ...args], {
    cwd,
    encoding: 'utf8'
  });
}

function readVersionFiles(dir: string) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const plugin = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
  const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  const lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
  return { pkg, plugin, readme, lock };
}

describe('Release Version Automation', () => {
  test('release version guard accepts a tag matching package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const result = runScript(['check', `v${pkg.version}`], rootDir);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Version parity OK: v${pkg.version}`);
  });

  test('release version guard rejects a mismatched release tag', () => {
    const result = runScript(['check', 'v9.9.9'], rootDir);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('does not match package.json');
  });

  test('release version guard rejects plugin.json and README drift', () => {
    const pluginFixture = createFixture('1.2.3', {
      pluginVersion: '1.2.2',
      tag: 'v1.2.3'
    });
    const pluginResult = runScript(['check', 'v1.2.3', '--root', pluginFixture.dir]);
    expect(pluginResult.status).not.toBe(0);
    expect(pluginResult.stderr).toContain('plugin.json');

    const readmeFixture = createFixture('1.2.3', {
      readmeVersion: '1.2.2',
      tag: 'v1.2.3'
    });
    const readmeResult = runScript(['check', 'v1.2.3', '--root', readmeFixture.dir]);
    expect(readmeResult.status).not.toBe(0);
    expect(readmeResult.stderr).toContain('README.md');
  });

  test('release prepare bumps patch and syncs all version files into one commit and tag', () => {
    const fixture = createFixture('0.1.6', { tag: 'v0.1.6' });
    const outputFile = path.join(fixture.dir, 'github-output.txt');
    const result = runScript([
      'prepare',
      '--root',
      fixture.dir,
      '--github-output',
      outputFile
    ]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('bumped=true');
    expect(result.stdout).toContain('new-tag=v0.1.7');

    const outputLines = fs.readFileSync(outputFile, 'utf8').trim().split('\n');
    expect(outputLines).toContain('bumped=true');
    expect(outputLines).toContain('new-tag=v0.1.7');

    expect(git(fixture.dir, ['log', '-1', '--format=%s'])).toBe('chore(release): v0.1.7');
    expect(git(fixture.dir, ['rev-parse', 'HEAD^'])).toBe(fixture.head);

    const files = readVersionFiles(fixture.dir);
    expect(files.pkg.version).toBe('0.1.7');
    expect(files.plugin.version).toBe('0.1.7');
    expect(files.readme).toContain('ajxcodes/critique@v0.1.7');
    expect(files.lock.version).toBe('0.1.7');
    expect(files.lock.packages[''].version).toBe('0.1.7');

    expect(git(fixture.dir, ['rev-parse', 'v0.1.7'])).toBe(
      git(fixture.dir, ['rev-parse', 'HEAD'])
    );
  });

  test('release prepare tags an existing bumped version without bumping again', () => {
    const fixture = createFixture('0.1.8', { tag: 'v0.1.7' });
    const result = runScript(['prepare', '--root', fixture.dir]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('bumped=true');
    expect(result.stdout).toContain('new-tag=v0.1.8');
    expect(git(fixture.dir, ['rev-parse', 'HEAD'])).toBe(fixture.head);
    expect(git(fixture.dir, ['rev-parse', 'v0.1.8'])).toBe(fixture.head);
  });

  test('release prepare fails when package.json is behind the latest tag', () => {
    const fixture = createFixture('0.1.6', { tag: 'v0.1.7' });
    const result = runScript(['prepare', '--root', fixture.dir]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('behind latest release tag v0.1.7');
  });

  test('release prepare is a no-op when HEAD already has a version tag', () => {
    const fixture = createFixture('0.1.8', { tag: 'v0.1.8', tagAtHead: true });
    const tagsBefore = git(fixture.dir, ['tag', '--list']);
    const outputFile = path.join(fixture.dir, 'github-output.txt');
    const result = runScript([
      'prepare',
      '--root',
      fixture.dir,
      '--github-output',
      outputFile
    ]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('bumped=false');
    expect(fs.readFileSync(outputFile, 'utf8')).toContain('bumped=false');
    expect(git(fixture.dir, ['rev-parse', 'HEAD'])).toBe(fixture.head);
    expect(git(fixture.dir, ['tag', '--list'])).toBe(tagsBefore);
  });

  test('release sync updates plugin.json, README.md, and package-lock.json from package.json', () => {
    const fixture = createFixture('2.0.0', {
      pluginVersion: '1.9.9',
      readmeVersion: '1.9.9',
      lockVersion: '1.9.9'
    });
    const result = runScript(['sync', '--root', fixture.dir]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Synced version to v2.0.0');

    const files = readVersionFiles(fixture.dir);
    expect(files.plugin.version).toBe('2.0.0');
    expect(files.readme).toContain('ajxcodes/critique@v2.0.0');
    expect(files.lock.version).toBe('2.0.0');
    expect(files.lock.packages[''].version).toBe('2.0.0');
  });

  test('release prepare rebuilds and commits the prebuilt action bundle when bundle sources exist', () => {
    const fixture = createFixture('0.1.6', { tag: 'v0.1.6' });
    fs.mkdirSync(path.join(fixture.dir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(fixture.dir, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(fixture.dir, 'src', 'index.ts'),
      'export const version = 1;\n'
    );
    fs.writeFileSync(
      path.join(fixture.dir, 'dist', 'index.js'),
      '// prebuilt action bundle v0.1.6\n'
    );
    fs.writeFileSync(
      path.join(fixture.dir, 'bundle.mjs'),
      `import * as fs from 'node:fs';\n` +
        `const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));\n` +
        `fs.mkdirSync('dist', { recursive: true });\n` +
        `fs.writeFileSync('dist/index.js', \`// prebuilt action bundle v\${pkg.version}\\n\`);\n`
    );
    git(fixture.dir, ['add', '.']);
    git(fixture.dir, ['commit', '-qm', 'add bundle sources']);

    const result = runScript(['prepare', '--root', fixture.dir]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('bumped=true');
    expect(result.stdout).toContain('new-tag=v0.1.7');

    const diskBundle = fs.readFileSync(path.join(fixture.dir, 'dist', 'index.js'), 'utf8');
    expect(diskBundle).toContain('0.1.7');

    const taggedBundle = git(fixture.dir, ['show', 'v0.1.7:dist/index.js']);
    expect(taggedBundle).toContain('0.1.7');

    const committedFiles = git(fixture.dir, [
      'show',
      '--pretty=format:',
      '--name-only',
      'HEAD'
    ]);
    expect(committedFiles).toContain('dist/index.js');
  });
});
