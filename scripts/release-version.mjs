#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

const CHECK_TAG_RE = /^v?(\d+\.\d+\.\d+(?:-[\w.]+)?)$/;
const STRICT_TAG_RE = /^v(\d+)\.(\d+)\.(\d+)$/;
const README_REF_RE = /ajxcodes\/critique@v[\d.]+/g;
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;

function readPackageVersion(root) {
  const pkgPath = path.join(root, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    throw new Error('package.json not found');
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (typeof pkg.version !== 'string' || !VERSION_RE.test(pkg.version)) {
    throw new Error(`package.json has an invalid version: ${pkg.version}`);
  }
  return pkg.version;
}

function syncFiles(root, version = readPackageVersion(root)) {
  const pluginPath = path.join(root, 'plugin.json');
  const plugin = JSON.parse(fs.readFileSync(pluginPath, 'utf8'));
  plugin.version = version;
  fs.writeFileSync(pluginPath, `${JSON.stringify(plugin, null, 2)}\n`);

  const readmePath = path.join(root, 'README.md');
  const readme = fs.readFileSync(readmePath, 'utf8');
  fs.writeFileSync(
    readmePath,
    readme.replace(README_REF_RE, `ajxcodes/critique@v${version}`)
  );

  const lockPath = path.join(root, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    lock.version = version;
    if (lock.packages && lock.packages['']) {
      lock.packages[''].version = version;
    }
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  }

  console.log(`Synced version to v${version}`);
}

function rebuildBundleIfPresent(root) {
  const bundleScript = path.join(root, 'bundle.mjs');
  const entryPath = path.join(root, 'src', 'index.ts');
  if (!fs.existsSync(bundleScript) || !fs.existsSync(entryPath)) {
    return false;
  }
  try {
    execFileSync(process.execPath, [bundleScript], {
      cwd: root,
      stdio: 'pipe'
    });
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    const stdout = err.stdout ? String(err.stdout).trim() : '';
    const message = stderr || stdout || (err && err.message ? err.message : String(err));
    throw new Error(`Failed to rebuild action bundle: ${message}`);
  }
  return fs.existsSync(path.join(root, 'dist', 'index.js'));
}

function collectInternalMismatches(root) {
  const pkgVersion = readPackageVersion(root);
  const mismatches = [];

  const pluginPath = path.join(root, 'plugin.json');
  if (!fs.existsSync(pluginPath)) {
    mismatches.push('plugin.json is missing');
  } else {
    const plugin = JSON.parse(fs.readFileSync(pluginPath, 'utf8'));
    if (plugin.version !== pkgVersion) {
      mismatches.push(
        `plugin.json version ${plugin.version} does not match package.json ${pkgVersion}`
      );
    }
  }

  const readmePath = path.join(root, 'README.md');
  if (!fs.existsSync(readmePath)) {
    mismatches.push('README.md is missing');
  } else {
    const readme = fs.readFileSync(readmePath, 'utf8');
    const expectedRef = `ajxcodes/critique@v${pkgVersion}`;
    if (!readme.includes(expectedRef)) {
      mismatches.push(
        `README.md action reference does not match package.json ${pkgVersion} (expected ${expectedRef})`
      );
    }
  }

  const lockPath = path.join(root, 'package-lock.json');
  if (!fs.existsSync(lockPath)) {
    mismatches.push('package-lock.json is missing');
  } else {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (lock.version !== pkgVersion) {
      mismatches.push(
        `package-lock.json version ${lock.version} does not match package.json ${pkgVersion}`
      );
    }
    if (lock.packages && lock.packages['']) {
      const rootVersion = lock.packages[''].version;
      if (rootVersion !== pkgVersion) {
        mismatches.push(
          `package-lock.json packages[""].version ${rootVersion} does not match package.json ${pkgVersion}`
        );
      }
    }
  }

  return mismatches;
}

function verify(root) {
  const mismatches = collectInternalMismatches(root);
  if (mismatches.length > 0) {
    throw new Error(mismatches.join('\n'));
  }
  const version = readPackageVersion(root);
  console.log(`Version files OK: v${version}`);
}

function check(root, rawTag) {
  const tag = rawTag || process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME;
  if (!tag) {
    throw new Error('Missing release tag (pass a tag, RELEASE_TAG, or GITHUB_REF_NAME)');
  }
  const match = String(tag).match(CHECK_TAG_RE);
  if (!match) {
    throw new Error(`Invalid release tag: ${tag}`);
  }
  const tagVersion = match[1];
  const pkgVersion = readPackageVersion(root);
  const mismatches = [];

  if (tagVersion !== pkgVersion) {
    mismatches.push(`tag ${tag} does not match package.json ${pkgVersion}`);
  }
  mismatches.push(...collectInternalMismatches(root));

  if (mismatches.length > 0) {
    throw new Error(mismatches.join('\n'));
  }
  console.log(`Version parity OK: v${pkgVersion}`);
}

function parseVersion(version) {
  const [core, pre = ''] = String(version).split('-');
  const [major, minor, patch] = core.split('.').map(Number);
  return { major, minor, patch, pre };
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (const key of ['major', 'minor', 'patch']) {
    if (pa[key] !== pb[key]) {
      return pa[key] > pb[key] ? 1 : -1;
    }
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

function nextPatch(version) {
  const match = String(version).match(/^(\d+)\.(\d+)\.(\d+)(?:-[\w.]+)?$/);
  if (!match) {
    throw new Error(`Invalid package.json version: ${version}`);
  }
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

function git(root, args) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    const stdout = err.stdout ? String(err.stdout).trim() : '';
    throw new Error(stderr || stdout || `git ${args.join(' ')} failed`);
  }
}

function strictTags(tags) {
  return tags.filter((tag) => STRICT_TAG_RE.test(tag));
}

function listStrictTags(root) {
  const out = git(root, ['tag', '--list', 'v*']);
  return strictTags(
    out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
  );
}

function sortTagsNumerically(tags) {
  return [...tags].sort((a, b) => compareVersions(a.slice(1), b.slice(1)));
}

function latestStrictTag(root) {
  const tags = sortTagsNumerically(listStrictTags(root));
  return tags.length > 0 ? tags[tags.length - 1] : null;
}

function headStrictTags(root) {
  const out = git(root, ['tag', '--points-at', 'HEAD']);
  return strictTags(
    out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
  );
}

function emitPrepareOutput(result, root, githubOutput) {
  const content = `bumped=${result.bumped}\nnew-tag=${result.newTag}\n`;
  if (githubOutput) {
    const outputPath = path.resolve(root, githubOutput);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.appendFileSync(outputPath, content);
  }
  process.stdout.write(content);
}

function prepare(root, githubOutput) {
  const pkgVersion = readPackageVersion(root);
  const headTags = sortTagsNumerically(headStrictTags(root));
  const matchingHeadTag = headTags.find((tag) => tag.slice(1) === pkgVersion);
  if (matchingHeadTag) {
    check(root, matchingHeadTag);
    emitPrepareOutput({ bumped: false, newTag: '' }, root, githubOutput);
    return;
  }

  const latestTag = latestStrictTag(root);
  const latestVersion = latestTag ? latestTag.slice(1) : '0.0.0';
  const comparison = compareVersions(pkgVersion, latestVersion);

  if (comparison < 0) {
    throw new Error(
      `package.json version ${pkgVersion} is behind latest release tag v${latestVersion}`
    );
  }

  if (comparison > 0) {
    rebuildBundleIfPresent(root);
    verify(root);
    const bundleFile = path.join(root, 'dist', 'index.js');
    const bundleChanged =
      fs.existsSync(bundleFile) &&
      git(root, ['status', '--porcelain', '--', 'dist/index.js']).trim().length > 0;
    if (bundleChanged) {
      git(root, ['add', 'dist/index.js']);
    }
    if (headTags.length > 0 || bundleChanged) {
      git(root, ['commit', '--allow-empty', '-m', `chore(release): v${pkgVersion}`]);
    }
    git(root, ['tag', `v${pkgVersion}`]);
    emitPrepareOutput({ bumped: true, newTag: `v${pkgVersion}` }, root, githubOutput);
    return;
  }

  const next = nextPatch(pkgVersion);
  const pkgPath = path.join(root, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  pkg.version = next;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  syncFiles(root, next);
  rebuildBundleIfPresent(root);

  const files = [
    'package.json',
    'plugin.json',
    'README.md',
    'package-lock.json',
    'dist/index.js'
  ].filter((file) => fs.existsSync(path.join(root, file)));
  git(root, ['add', ...files]);
  git(root, ['commit', '-m', `chore(release): v${next}`]);
  git(root, ['tag', `v${next}`]);
  emitPrepareOutput({ bumped: true, newTag: `v${next}` }, root, githubOutput);
}

function main() {
  const argv = process.argv.slice(2);
  let command = null;
  const positionals = [];
  let root = process.cwd();
  let githubOutput = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') {
      root = argv[i + 1];
      i += 1;
      if (!root) throw new Error('--root requires a directory');
    } else if (arg.startsWith('--root=')) {
      root = arg.slice('--root='.length);
    } else if (arg === '--github-output') {
      githubOutput = argv[i + 1];
      i += 1;
      if (!githubOutput) throw new Error('--github-output requires a file path');
    } else if (arg.startsWith('--github-output=')) {
      githubOutput = arg.slice('--github-output='.length);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!command) {
      command = arg;
    } else {
      positionals.push(arg);
    }
  }

  root = path.resolve(root);

  switch (command) {
    case 'sync':
      syncFiles(root);
      rebuildBundleIfPresent(root);
      break;
    case 'verify':
      verify(root);
      break;
    case 'check':
      check(root, positionals[0]);
      break;
    case 'prepare':
      prepare(root, githubOutput);
      break;
    default:
      throw new Error(
        'Usage: release-version.mjs <sync|verify|check [tag]|prepare> [--root <dir>] [--github-output <file>]'
      );
  }
}

try {
  main();
} catch (err) {
  console.error(err && err.message ? err.message : String(err));
  process.exit(1);
}
