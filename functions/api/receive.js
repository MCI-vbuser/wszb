// POST /api/receive
// Body: { code: "482913" }
// Resp: { v: 1, ts, data: { ... } }

export async function onRequestPost(context) {
  const { request, env } = context;
  const H = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  };
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  // —— 限流：每 IP 每分钟最多 20 次接收尝试（防枚举） ——
  const minute = Math.floor(Date.now() / 60000);
  const rlKey = `rl:rx:${ip}:${minute}`;
  try {
    const n = parseInt((await env.TRANSFER_KV.get(rlKey)) || '0', 10);
    if (n >= 20) return json({ error: 'rate_limited', message: '尝试过于频繁，请稍后再试' }, 429);
    await env.TRANSFER_KV.put(rlKey, String(n + 1), { expirationTtl: 120 });
  } catch (_) {}

  let body;
  try { body = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }

  const code = String(body.code || '').trim();
  if (!/^\d{6}$/.test(code)) {
    return json({ error: 'bad_code', message: '传输码必须是 6 位数字' }, 400);
  }

  const key = `code:${code}`;
  const payload = await env.TRANSFER_KV.get(key);
  if (!payload) {
    return json({ error: 'not_found', message: '传输码不存在、已过期或已被使用' }, 404);
  }

  // —— 一次性：读取后立即删除 ——
  await env.TRANSFER_KV.delete(key);

  return new Response(payload, { status: 200, headers: H });
}