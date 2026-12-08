import { build } from 'esbuild';
import { build as viteBuild } from 'vite';

await build({
  entryPoints: ['src/main/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: 'dist/main/index.js',
  external: ['electron'],
  sourcemap: false,
});

await build({
  entryPoints: ['src/preload/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: 'dist/preload/index.js',
  external: ['electron'],
  sourcemap: false,
});

await viteBuild();
