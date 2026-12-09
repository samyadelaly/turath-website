// Compatibility wrapper: scripts/generate-sitemap.js is the single source of truth.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const generator = path.join(__dirname, 'generate-sitemap.js');
const result = spawnSync(process.execPath, [generator], {
  cwd: repoRoot,
  stdio: 'inherit'
});

if (result.error) throw result.error;
process.exit(result.status ?? 1);
