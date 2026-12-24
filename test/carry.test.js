import { expect, it } from 'vitest';
import { pack, unpack } from '../public/carry.js';

it('装进链接再取出来，内容不变，且只含网址里安全的字符', async () => {
  const data = { machines: Array.from({ length: 20 }, (_, i) => ({ label: `东京 · 博客 ${i} 🐔`, cost: 9.99 + i, months: 12, due: '2027-01-31' })), watches: [], favs: [] };
  const text = await pack(data);
  expect(text).toMatch(/^[\w-]+$/);
  expect(text.length).toBeLessThan(900);
  expect(await unpack(text)).toEqual(data);
});
it('损坏的内容和解压后过大的内容都会报错', async () => {
  await expect(unpack('abc')).rejects.toThrow();
  await expect(unpack('%%%')).rejects.toThrow();
  await expect(unpack(await pack({ a: 'x'.repeat(990_000) }))).resolves.toBeTruthy();
  const big = new Uint8Array(await new Response(new Blob([new Uint8Array(5_000_000)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  await expect(unpack(Buffer.from(big).toString('base64url'))).rejects.toThrow('太大');
});
