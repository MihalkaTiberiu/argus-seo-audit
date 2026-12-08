import type { Settings } from '../shared/types';
import type { SecretBox } from './secrets';

export async function draftWithModel(
  system: string,
  user: string,
  settings: Settings,
  secrets: SecretBox,
): Promise<{ source: 'ollama' | 'xai'; text: string } | null> {
  const xai = secrets.get('xai');
  if (xai) {
    const text = await xaiChat(settings.xaiModel || 'grok-4.7', system, user, xai);
    return { source: 'xai', text };
  }
  const alive = await ollamaAlive(settings.ollamaUrl);
  if (!alive) return null;
  const text = await ollamaChat(settings.ollamaUrl, settings.ollamaModel || 'qwen3:8b', system, user);
  return { source: 'ollama', text };
}

export async function ollamaAlive(base: string): Promise<boolean> {
  try {
    const res = await fetch(base.replace(/\/$/, '') + '/api/tags', { signal: AbortSignal.timeout(2500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ollamaChat(base: string, model: string, system: string, user: string): Promise<string> {
  const res = await fetch(base.replace(/\/$/, '') + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`Ollama returned ${res.status}. Is ${model} pulled?`);
  const data = (await res.json()) as { message?: { content?: string } };
  return data.message?.content || '';
}

async function xaiChat(model: string, system: string, user: string, key: string): Promise<string> {
  const res = await fetch('https://api.x.ai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: AbortSignal.timeout(120000),
  });
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(data.error?.message || `xAI returned ${res.status}.`);
  return data.choices?.[0]?.message?.content || '';
}
