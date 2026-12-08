import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('argusDesktop', {
  pickFolder: (): Promise<string> => ipcRenderer.invoke('argus:pick-folder'),
  copy: (text: string): Promise<boolean> => ipcRenderer.invoke('argus:copy', text),
});
