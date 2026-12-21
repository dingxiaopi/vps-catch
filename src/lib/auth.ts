const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}
function equal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const SESSION_SECONDS = 7 * 86400;
export const passwordMatches = async (input: string, password: string) =>
  equal(await hmac('compare', input), await hmac('compare', password));
/** 会话用密码签名，改密码后旧会话全部失效 */
export async function createSession(password: string, at: number): Promise<string> {
  const exp = String(at + SESSION_SECONDS);
  return `${exp}.${await hmac(password, `session:${exp}`)}`;
}
export async function sessionValid(token: string | undefined, password: string, at: number): Promise<boolean> {
  const [exp, sig] = (token ?? '').split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < at) return false;
  return equal(sig, await hmac(password, `session:${exp}`));
}
