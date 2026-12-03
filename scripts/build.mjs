// Production build: bundles our TypeScript into dist/*.js. Packages in node_modules stay external.
import { rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });

await build({
  entryPoints: {
    index: 'src/index.ts',
    migrate: 'src/db/migrate.ts',
    // EXP-15: 'create-admin': 'scripts/create-admin.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
});
