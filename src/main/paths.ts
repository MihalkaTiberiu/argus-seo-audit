import fs from 'node:fs';
import path from 'node:path';

export interface AppPaths {
  root: string;
  data: string;
  outboxDefault: string;
}

export function appPaths(root: string): AppPaths {
  const paths = {
    root,
    data: path.join(root, 'data'),
    outboxDefault: path.join(root, 'outbox'),
  };
  fs.mkdirSync(paths.data, { recursive: true });
  return paths;
}
