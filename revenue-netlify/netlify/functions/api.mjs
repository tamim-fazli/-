import { getDatabase } from '@netlify/database';
import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
let pool;
const q = async (text, params) => (await (pool ??= getDatabase().pool).query(text, params)).rows;

const year = () => Number(process.env.FISCAL_YEAR) || 1403;
const secret = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set (32+ characters)');
  return s;
};
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

async function hashPassword(p) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${(await scryptAsync(p, salt, 32)).toString('hex')}`;
}
async function checkPassword(p, user) {
  // The first admin has no stored password: it comes from the ADMIN_PASSWORD variable.
  if (user.password_hash === '!') {
    const env = process.env.ADMIN_PASSWORD;
    return user.role === 'admin' && !!env && env.length >= 10 && same(p, env);
  }
  const [, salt, hash] = user.password_hash.split('$');
  return timingSafeEqual(await scryptAsync(p, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
}

// Signed, stateless session. Includes the password hash in the signature,
// so resetting a password logs that user out.
const sign = (data, hash) => createHmac('sha256', secret()).update(`${data}.${hash}`).digest('base64url');
const cookie = (value, maxAge) => `session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
async function currentUser(req) {
  const m = /(?:^|;\s*)session=(\d+)\.(\d+)\.([\w-]+)/.exec(req.headers.get('cookie') || '');
  if (!m || Number(m[2]) < Date.now()) return null;
  const [user] = await q('SELECT * FROM users WHERE id = $1', [m[1]]);
  return user && same(m[3], sign(`${m[1]}.${m[2]}`, user.password_hash)) ? user : null;
}

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const text = (v, max) => {
  const s = String(v ?? '').trim();
  if (!s || s.length > max) throw new HttpError(400, 'لطفاً تمام خانه‌ها را درست پر کنید.');
  return s;
};
const amount = (v) => {
  const n = Number(v || 0);
  if (!Number.isFinite(n) || Math.abs(n) > 1e15) throw new HttpError(400, 'رقم واردشده درست نیست.');
  return n;
};
const id = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new HttpError(400, 'شناسه نادرست است.');
  return n;
};
const newPassword = (v) => {
  const p = String(v ?? '');
  if (p.length < 8 || p.length > 100) throw new HttpError(400, 'رمز عبور باید حداقل ۸ حرف باشد.');
  return p;
};
const randomPassword = () =>
  Array.from({ length: 10 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');

async function login(body) {
  const fail = () => new HttpError(401, 'نام کاربری یا رمز عبور اشتباه است!');
  const [user] = await q('SELECT * FROM users WHERE username = $1', [String(body.username ?? '').trim()]);
  if (!user) throw fail();
  if (user.locked_until && new Date(user.locked_until) > new Date())
    throw new HttpError(429, 'به دلیل تلاش‌های ناموفق، ۱۵ دقیقه بعد دوباره امتحان کنید.');
  if (!(await checkPassword(String(body.password ?? '').slice(0, 100), user))) {
    await q(`UPDATE users SET
      locked_until = CASE WHEN failed_logins >= 9 THEN now() + interval '15 minutes' END,
      failed_logins = CASE WHEN failed_logins >= 9 THEN 0 ELSE failed_logins + 1 END
      WHERE id = $1`, [user.id]);
    throw fail();
  }
  await q('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [user.id]);
  const data = `${user.id}.${Date.now() + 8 * 3600e3}`;
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(`${data}.${sign(data, user.password_hash)}`, 8 * 3600) });
}

const COLS = ['forecast_amount', 'q1_amount', 'q2_amount', 'q3_amount', 'q4_amount'];

async function dashboard(user, url) {
  const out = {
    user: { role: user.role, full_name: user.full_name, location_name: user.location_name },
    year: year(),
  };
  if (user.role === 'user') {
    out.codes = await q('SELECT * FROM classification_codes ORDER BY category, code, id');
    out.rows = await q(`SELECT r.code_id, c.code, c.description, c.category, ${COLS.map((c) => 'r.' + c).join(',')}
      FROM revenue_reports r JOIN classification_codes c ON c.id = r.code_id
      WHERE r.user_id = $1 AND r.fiscal_year = $2 ORDER BY c.category, c.code, c.id`, [user.id, year()]);
  } else {
    const filter = url.searchParams.get('filter_user') || 'all';
    const params = [year()];
    let only = '';
    if (filter !== 'all') { params.push(id(filter)); only = 'AND r.user_id = $2'; }
    out.users = await q(`SELECT id, username, location_name, full_name FROM users WHERE role = 'user' ORDER BY id`);
    out.rows = await q(`SELECT c.code, c.description, c.category,
      ${COLS.map((c) => `COALESCE(SUM(r.${c}),0) AS ${c}`).join(',')}
      FROM classification_codes c
      LEFT JOIN revenue_reports r ON r.code_id = c.id AND r.fiscal_year = $1 ${only}
      GROUP BY c.id ORDER BY c.category, c.code, c.id`, params);
  }
  return json(out);
}

const actions = {
  async 'save-revenue'(user, body) {
    const codeId = id(body.code_id);
    const [code] = await q('SELECT 1 FROM classification_codes WHERE id = $1', [codeId]);
    if (!code) throw new HttpError(400, 'کود تصنیف یافت نشد.');
    await q(`INSERT INTO revenue_reports (user_id, code_id, fiscal_year, ${COLS.join(',')})
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (user_id, code_id, fiscal_year) DO UPDATE SET
      ${COLS.map((c) => `${c} = EXCLUDED.${c}`).join(',')}, updated_at = now()`,
      [user.id, codeId, year(), ...COLS.map((c) => amount(body[c]))]);
    return { message: 'اطلاعات کود تصنیف انتخاب‌شده با موفقیت در دیتابیس مرکزی ذخیره گردید.' };
  },
  async 'add-user'(_, body) {
    const username = text(body.new_username, 50);
    const location = text(body.new_location, 150);
    const rows = await q(`INSERT INTO users (username, password_hash, full_name, location_name)
      VALUES ($1,$2,$3,$4) ON CONFLICT (username) DO NOTHING RETURNING id`,
      [username, await hashPassword(newPassword(body.new_password)), text(body.new_fullname, 100), location]);
    if (!rows.length) throw new HttpError(409, 'خطا: این نام کاربری قبلاً در سیستم ثبت شده است.');
    return { message: `کاربر جدید برای موقعیت (${location}) با نام کاربری (${username}) ایجاد شد.` };
  },
  async 'update-location'(_, body) {
    const uid = id(body.edit_user_id);
    await q(`UPDATE users SET location_name = $1, full_name = $2 WHERE id = $3 AND role = 'user'`,
      [text(body.edit_location_name, 150), text(body.edit_full_name, 100), uid]);
    if (body.edit_password) {
      await q(`UPDATE users SET password_hash = $1, failed_logins = 0, locked_until = NULL
        WHERE id = $2 AND role = 'user'`, [await hashPassword(newPassword(body.edit_password)), uid]);
    }
    return { message: 'مشخصات موقعیت با موفقیت بروزرسانی شد.' };
  },
  // Gives random passwords to locations that have none yet, 25 per request
  // to stay well inside the function time limit.
  async 'generate-passwords'() {
    const pending = await q(`SELECT id FROM users WHERE role = 'user' AND password_hash = '!' ORDER BY id LIMIT 25`);
    const created = [];
    for (const { id: uid } of pending) {
      const password = randomPassword();
      const [row] = await q(`UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = '!'
        RETURNING username, location_name`, [await hashPassword(password), uid]);
      if (row) created.push({ ...row, password });
    }
    return { created, done: pending.length < 25 };
  },
};

export default async (req) => {
  try {
    const url = new URL(req.url);
    const route = url.pathname.replace(/^\/api\//, '');
    if (req.method === 'GET' && route === 'dashboard') {
      const user = await currentUser(req);
      return user ? await dashboard(user, url) : json({ error: 'unauthorized' }, 401);
    }
    // JSON-only POSTs (plus SameSite=Strict) block cross-site form submissions.
    if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json'))
      return json({ error: 'not found' }, 404);
    const body = (await req.json().catch(() => null)) || {};
    if (route === 'login') return await login(body);
    if (route === 'logout') return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
    const user = await currentUser(req);
    if (!user) return json({ error: 'unauthorized' }, 401);
    if (!Object.hasOwn(actions, route)) return json({ error: 'not found' }, 404);
    if (user.role !== (route === 'save-revenue' ? 'user' : 'admin')) return json({ error: 'forbidden' }, 403);
    return json(await actions[route](user, body));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'خطای سرور. لطفاً دوباره امتحان کنید.' }, 500);
  }
};

export const config = { path: '/api/*' };
