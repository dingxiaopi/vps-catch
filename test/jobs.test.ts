import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { enrichInbox } from '../src/jobs';
import { extractByRules } from '../src/lib/extract';

const title = 'Acme KVM VPS | 2GB RAM | $10/yr';
function setup(run: () => Promise<unknown>) {
  const writes: string[] = [];
  const item = { id: 1, title, excerpt: '', extracted: JSON.stringify(extractByRules(title, '')) };
  const stmt = (sql: string) => ({ bind: () => stmt(sql), all: async () => ({ results: [item] }), run: async () => { writes.push(sql); } });
  return { writes, env: { DB: { prepare: stmt }, AI: { run }, AI_MODEL: 'm', SITE_NAME: 's' } as unknown as Env };
}
describe('AI 补全', () => {
  it('服务不可用时报错，且不改动条目', async () => {
    const { env, writes } = setup(async () => { throw new Error('quota exceeded'); });
    await expect(enrichInbox(env)).rejects.toThrow('quota exceeded');
    expect(writes).toEqual([]);
  });
  it('模型给不出 JSON 时只把这一条标为失败', async () => {
    const { env, writes } = setup(async () => { throw new Error("JSON Mode couldn't be met"); });
    expect(await enrichInbox(env)).toContain('0/1');
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain("'failed'");
  });
  it('正常返回时标为完成', async () => {
    const { env, writes } = setup(async () => ({ response: { provider: 'Acme', regions: [], routes: [], plans: [{ price: 10, currency: 'USD', cycle: 'yearly' }] } }));
    expect(await enrichInbox(env)).toBe('AI 处理 1/1 条');
    expect(writes[0]).toContain("'done'");
  });
});
