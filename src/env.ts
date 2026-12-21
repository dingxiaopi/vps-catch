export type Env = {
  DB: D1Database;
  AI?: Ai;
  SITE_NAME: string;
  DEMO_MODE?: string;
  FORCE_HTTPS?: string;
  AI_MODEL: string;
  ADMIN_PASSWORD?: string;
  /** 抓取程序导入数据用的密钥 */
  IMPORT_TOKEN?: string;
};
export type AppEnv = { Bindings: Env; Variables: { /** 数据库读不到、正在用旧数据时，那份数据的时间（毫秒） */ offline?: number } };
