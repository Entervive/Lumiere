import { build } from 'esbuild';

await build({
  entryPoints: ['server.ts'],
  outfile: 'server-prod.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
});
