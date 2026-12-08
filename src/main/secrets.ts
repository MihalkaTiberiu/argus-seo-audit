import fs from 'node:fs';
import path from 'node:path';

export interface SecretBox {
  available: boolean;
  reason: string;
  set(name: string, value: string): void;
  get(name: string): string | null;
  has(name: string): boolean;
  delete(name: string): void;
}

const NAMES = ['xai', 'psi', 'gscClientId', 'gscClientSecret', 'gscRefresh'] as const;
export type SecretName = (typeof NAMES)[number];

export function isSecretName(name: string): name is SecretName {
  return (NAMES as readonly string[]).includes(name);
}

export function electronSecrets(file: string, safeStorage: { isEncryptionAvailable(): boolean; encryptString(value: string): Buffer; decryptString(value: Buffer): string }): SecretBox {
  const available = safeStorage.isEncryptionAvailable();
  const read = (): Record<string, string> => {
    if (!fs.existsSync(file)) return {};
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
    } catch {
      return {};
    }
  };
  const write = (data: Record<string, string>) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data));
  };
  return {
    available,
    reason: available
      ? 'Keys are encrypted with the Windows user account (Electron safeStorage / DPAPI). They are not stored as plaintext.'
      : 'This machine cannot encrypt secrets. Argus will not save keys in plaintext.',
    set(name, value) {
      if (!available) throw new Error('Encryption is not available. Argus will not save this key in plaintext.');
      const all = read();
      if (!value) delete all[name];
      else all[name] = safeStorage.encryptString(value).toString('base64');
      write(all);
    },
    get(name) {
      const raw = read()[name];
      if (!raw || !available) return null;
      try {
        return safeStorage.decryptString(Buffer.from(raw, 'base64'));
      } catch {
        return null;
      }
    },
    has(name) {
      return !!read()[name];
    },
    delete(name) {
      const all = read();
      delete all[name];
      write(all);
    },
  };
}

export function memorySecrets(): SecretBox {
  const data = new Map<string, string>();
  return {
    available: true,
    reason: 'In-memory only.',
    set(name, value) {
      if (!value) data.delete(name);
      else data.set(name, value);
    },
    get: (name) => data.get(name) ?? null,
    has: (name) => data.has(name),
    delete: (name) => data.delete(name),
  };
}
