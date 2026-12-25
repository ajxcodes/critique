#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import * as esbuild from 'esbuild';

function parseRoot(argv) {
  let root = process.cwd();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') {
      root = argv[i + 1];
      i += 1;
      if (!root) {
        throw new Error('--root requires a directory');
      }
    } else if (arg.startsWith('--root=')) {
      root = arg.slice('--root='.length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return path.resolve(root);
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function main() {
  const root = parseRoot(process.argv.slice(2));
  const pkgPath = path.join(root, 'package.json');
  const entryPath = path.join(root, 'src', 'index.ts');
  const bundlePath = path.join(root, 'dist', 'index.js');

  if (!fs.existsSync(pkgPath)) {
    throw new Error(`package.json not found under ${root}`);
  }
  if (!fs.existsSync(entryPath)) {
    throw new Error(`Action source entry point not found: ${entryPath}`);
  }
  if (!fs.existsSync(bundlePath)) {
    throw new Error(
      `Committed action bundle not found: ${bundlePath} (run "npm run build" and commit dist/index.js)`
    );
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const version = pkg.version;

  const result = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['src/index.ts'],
    bundle: true,
    platform: 'node',
    target: 'node24',
    outfile: 'dist/index.js',
    sourcemap: true,
    minify: false,
    define: { __CRITIQUE_VERSION__: JSON.stringify(version) },
    write: false
  });

  const freshOutput = result.outputFiles.find(
    (file) => file.path.endsWith('index.js') && !file.path.endsWith('.map')
  );
  if (!freshOutput) {
    throw new Error('esbuild did not produce a dist/index.js output');
  }

  const fresh = Buffer.from(freshOutput.contents);
  const committed = fs.readFileSync(bundlePath);

  if (!fresh.equals(committed)) {
    const freshHash = sha256(fresh);
    const committedHash = sha256(committed);
    console.error('Action bundle does not match a fresh build from source.');
    console.error(`  committed dist/index.js sha256: ${committedHash}`);
    console.error(`  fresh build            sha256: ${freshHash}`);
    console.error(
      'Run "npm run build" and commit the updated dist/index.js so the prebuilt bundle matches source.'
    );
    process.exit(1);
  }

  console.log(
    `Action bundle OK: dist/index.js matches source (sha256 ${sha256(committed)})`
  );
}

main().catch((err) => {
  console.error(err && err.message ? err.message : String(err));
  process.exit(1);
});
