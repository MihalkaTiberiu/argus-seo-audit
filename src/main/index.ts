import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, safeStorage, shell } from 'electron';
import { createServer } from './api';
import { appPaths } from './paths';
import { Runner } from './runner';
import { electronSecrets } from './secrets';
import { Store } from './store';

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let mainWindow: BrowserWindow | null = null;
let serverPort = 47321;

function rootDir(): string {
  if (app.isPackaged) return path.dirname(process.execPath);
  return path.resolve(process.cwd());
}

async function createWindow() {
  const paths = appPaths(rootDir());
  const store = new Store(paths.data);
  const secrets = electronSecrets(path.join(paths.data, 'secrets.bin'), safeStorage);
  const runner = new Runner(store, secrets);
  const settings = store.settings();
  serverPort = settings.apiPort;
  const rendererDir = app.isPackaged
    ? path.join(app.getAppPath(), 'dist', 'renderer')
    : path.join(process.cwd(), 'dist', 'renderer');
  const server = createServer({
    store,
    secrets,
    runner,
    paths,
    rendererDir,
    openExternal: (url) => void shell.openExternal(url),
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(serverPort, '127.0.0.1', () => resolve());
  });

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#14160f',
    title: 'Argus',
    autoHideMenuBar: true,
    icon: app.isPackaged ? undefined : path.join(process.cwd(), 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = `http://127.0.0.1:${serverPort}`;
    if (!url.startsWith(allowed)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });
  await mainWindow.loadURL(`http://127.0.0.1:${serverPort}/`);
}

app.whenReady().then(() => {
  ipcMain.handle('argus:pick-folder', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
    return result.canceled ? '' : result.filePaths[0] || '';
  });
  ipcMain.handle('argus:copy', (_event, text: string) => {
    clipboard.writeText(String(text || ''));
    return true;
  });
  return createWindow();
}).catch((err) => {
  dialog.showErrorBox('Argus could not start', err instanceof Error ? err.message : String(err));
  app.quit();
});

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.on('window-all-closed', () => app.quit());
