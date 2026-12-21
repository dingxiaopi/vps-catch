// 测试只用到这几个 Node 接口。装完整的 @types/node 会和 Cloudflare 的类型冲突
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function readdirSync(path: string): string[];
}
declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): { all(...args: never[]): unknown[]; run(...args: never[]): { changes: number | bigint } };
  }
}
