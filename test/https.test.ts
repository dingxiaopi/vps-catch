import { expect, it } from 'vitest';
import worker from '../src/index';

it('启用 HTTPS 后，在渲染登录页、访问数据库前保留路径和查询参数跳转', async () => {
  const env = { DB: {} as D1Database, SITE_NAME: 'Test', AI_MODEL: '', FORCE_HTTPS: '1' };
  for (const path of ['/admin/login', '/?region=japan&view=cards', '/api/import']) {
    const req = new Request('http://example.org' + path, { method: path === '/api/import' ? 'POST' : 'GET' });
    const res = await worker.fetch(req, env, {} as ExecutionContext);
    expect(res.status).toBe(308);
    expect(res.headers.get('Location')).toBe('https://example.org' + path);
  }
  const secure = await worker.fetch(new Request('https://example.org/admin/login'), env, {} as ExecutionContext);
  expect(secure.status).toBe(503); // HTTPS 进入后台鉴权，无密码时后台关闭
});
