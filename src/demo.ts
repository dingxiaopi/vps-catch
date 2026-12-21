import { touch } from './db';

/** 只平移演示数据的日期，保持价格曲线和用户保存在本机的档位 ID 不变。 */
export async function refreshDemo(db: D1Database, at: number) {
  const deals = "SELECT id FROM deals WHERE slug IN ('demo-la','demo-hk','demo-jp','demo-sg','demo-de','demo-os')";
  const plans = `SELECT id FROM plans WHERE name = 'Demo' AND deal_id IN (${deals})`;
  // 先平移历史记录，避免 checked_at 的跨日触发器再追加一条重复报价。
  await db.batch([
    ...['quotes', 'events'].map(table => db.prepare(
      `UPDATE ${table} SET at = at + ?1 - (SELECT checked_at FROM plans WHERE id = plan_id)
       WHERE plan_id IN (${plans})`
    ).bind(at)),
    db.prepare(`UPDATE plans SET checked_at = ?1 WHERE id IN (${plans})`).bind(at),
    db.prepare(`UPDATE deals SET created_at = ?1, updated_at = ?1 WHERE id IN (${deals})`).bind(at),
    touch(db),
  ]);
}
