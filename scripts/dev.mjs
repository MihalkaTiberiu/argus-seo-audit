import { build, context } from 'esbuild';
import { createServer } from 'vite';
import { spawn } from 'node:child_process';

const main = await context({
  entryPoints: ['src/main/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: 'dist/main/index.js',
  external: ['electron'],
});
const preload = await context({
  entryPoints: ['src/preload/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: 'dist/preload/index.js',
  external: ['electron'],
});
await main.rebuild();
await preload.rebuild();
await main.watch();
await preload.watch();

const vite = await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: true } });
await vite.listen();

const electron = spawn('npx', ['electron', '.'], { stdio: 'inherit', env: { ...process.env } });
electron.on('exit', () => process.exit(0));
