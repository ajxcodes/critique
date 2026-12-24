import { describe, test, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { CRITIQUE_VERSION } from '../../src/domain/constants';

describe('Version Parity & Drift Prevention', () => {
  const rootDir = path.resolve(__dirname, '../../');
  const packageJsonPath = path.join(rootDir, 'package.json');
  const pluginJsonPath = path.join(rootDir, 'plugin.json');
  const readmePath = path.join(rootDir, 'README.md');
  const packageLockPath = path.join(rootDir, 'package-lock.json');
  const releaseScript = path.join(rootDir, 'scripts', 'release-version.mjs');

  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
  const pluginJson = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf-8'));
  const readmeContent = fs.readFileSync(readmePath, 'utf-8');
  const packageLock = JSON.parse(fs.readFileSync(packageLockPath, 'utf-8'));

  test('package.json defines a valid SemVer version', () => {
    expect(packageJson.version).toBeDefined();
    expect(packageJson.version).toMatch(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/);
  });

  test('plugin.json version matches package.json version exactly', () => {
    expect(pluginJson.version).toBe(packageJson.version);
  });

  test('CRITIQUE_VERSION constant matches package.json version exactly', () => {
    expect(CRITIQUE_VERSION).toBe(packageJson.version);
  });

  test('README.md action reference matches package.json version', () => {
    const expectedActionRef = `ajxcodes/critique@v${packageJson.version}`;
    expect(readmeContent).toContain(expectedActionRef);
  });

  test('package-lock.json root version matches package.json version', () => {
    expect(packageLock.version).toBe(packageJson.version);
    expect(packageLock.packages[''].version).toBe(packageJson.version);
  });

  test('release version guard accepts a tag matching package.json', () => {
    const result = spawnSync(
      process.execPath,
      [releaseScript, 'check', `v${packageJson.version}`],
      { cwd: rootDir, encoding: 'utf-8' }
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Version parity OK: v${packageJson.version}`);
  });

  test('release version guard rejects a mismatched release tag', () => {
    const result = spawnSync(process.execPath, [releaseScript, 'check', 'v9.9.9'], {
      cwd: rootDir,
      encoding: 'utf-8'
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('does not match package.json');
  });

  test('release version guard rejects plugin.json and README drift', () => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'critique-parity-'));
    try {
      const version = '1.2.3';
      const writeFixture = (pluginVersion: string, readmeVersion: string): void => {
        fs.writeFileSync(
          path.join(fixture, 'package.json'),
          `${JSON.stringify({ name: 'critique', version }, null, 2)}\n`
        );
        fs.writeFileSync(
          path.join(fixture, 'plugin.json'),
          `${JSON.stringify({ name: 'critique', version: pluginVersion }, null, 2)}\n`
        );
        fs.writeFileSync(
          path.join(fixture, 'README.md'),
          `uses: ajxcodes/critique@v${readmeVersion}\n`
        );
        fs.writeFileSync(
          path.join(fixture, 'package-lock.json'),
          `${JSON.stringify(
            {
              name: 'critique',
              version,
              lockfileVersion: 3,
              packages: { '': { name: 'critique', version } }
            },
            null,
            2
          )}\n`
        );
      };

      writeFixture('1.2.2', version);
      const pluginResult = spawnSync(
        process.execPath,
        [releaseScript, 'check', `v${version}`, '--root', fixture],
        { encoding: 'utf-8' }
      );
      expect(pluginResult.status).not.toBe(0);
      expect(pluginResult.stderr).toContain('plugin.json');

      writeFixture(version, '1.2.2');
      const readmeResult = spawnSync(
        process.execPath,
        [releaseScript, 'check', `v${version}`, '--root', fixture],
        { encoding: 'utf-8' }
      );
      expect(readmeResult.status).not.toBe(0);
      expect(readmeResult.stderr).toContain('README.md');
    } finally {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  });
});
