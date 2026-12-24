export type Env = {
  DB: D1Database;
  AI?: Ai;
  SITE_NAME: string;
  DEMO_MODE?: string;
  FORCE_HTTPS?: string;
  /** Cloudflare Web Analytics 的站点令牌，会出现在网页里，不是密钥。填 auto 表示由 Cloudflare 自动插入脚本，这里只放行。不填就不统计 */
  ANALYTICS_TOKEN?: string;
  /** /mcp 的限流。没配置就不限 */
  MCP_LIMIT?: RateLimit;
  AI_MODEL: string;
  ADMIN_PASSWORD?: string;
  /** 抓取程序导入数据用的密钥 */
  IMPORT_TOKEN?: string;
};
export type AppEnv = { Bindings: Env; Variables: { /** 数据库读不到、正在用旧数据时，那份数据的时间（毫秒） */ offline?: number; /** 有没有配置过返佣链接，决定页脚写不写返佣说明 */ affiliate?: boolean } };
