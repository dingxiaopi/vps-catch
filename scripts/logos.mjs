import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const directory = new URL('../public/logos/', import.meta.url);
const output = new URL('../src/lib/logos.ts', import.meta.url);
const logos = (existsSync(directory) ? readdirSync(directory) : [])
  .filter(file => /^[a-z0-9_-]+\.png$/.test(file))
  .map(file => file.slice(0, -4))
  .sort();
const source = `// 由 scripts/logos.mjs 根据 public/logos 自动生成
export const LOGOS = new Set<string>(${JSON.stringify(logos)});
`;
if (!existsSync(output) || readFileSync(output, 'utf8') !== source) writeFileSync(output, source);
