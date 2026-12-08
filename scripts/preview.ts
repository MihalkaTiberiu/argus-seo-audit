import path from 'node:path';
import { createServer } from '../src/main/api';
import { appPaths } from '../src/main/paths';
import { Runner } from '../src/main/runner';
import { memorySecrets } from '../src/main/secrets';
import { Store } from '../src/main/store';

const root = path.resolve(process.env.ARGUS_ROOT || 'preview-data');
const paths = appPaths(root);
const store = new Store(paths.data);
const secrets = memorySecrets();
const server = createServer({
  store,
  secrets,
  runner: new Runner(store, secrets),
  paths,
  rendererDir: path.resolve('dist/renderer'),
  openExternal: (url) => console.log('open', url),
});

server.listen(47321, '127.0.0.1', () => {
  console.log(`Argus preview http://127.0.0.1:47321 token ${store.settings().apiToken}`);
});
