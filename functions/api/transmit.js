// POST /api/transmit
// Body: { data: { "shenghua_quiz_full_v1": "<json string>", ... } }
// Resp: { code: "482913", expiresIn: 600 }

export async function onRequestPost(context) {
  const { request, env } = context;
  const H = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  };
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  // —— 限流：每 IP 每分钟最多 5 次发送 ——
  const minute = Math.floor(Date.now() / 60000);
  const rlKey = `rl:tx:${ip}:${minute}`;
  try {
    const n = parseInt((await env.TRANSFER_KV.get(rlKey)) || '0', 10);
    if (n >= 5) return json({ error: 'rate_limited', message: '请求过于频繁，请稍后再试' }, 429);
    await env.TRANSFER_KV.put(rlKey, String(n + 1), { expirationTtl: 120 });
  } catch (_) { /* 限流失败不阻断 */ }

  let body;
  try { body = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
  if (!body || typeof body.data !== 'object' || body.data === null) {
    return json({ error: 'missing_data' }, 400);
  }

  const payload = JSON.stringify({ v: 1, ts: Date.now(), data: body.data });
  if (payload.length > 512 * 1024) {
    return json({ error: 'too_large', message: '数据过大（上限 512KB）' }, 413);
  }

  // —— 生成不冲突的 6 位码 ——
  let code = null;
  for (let i = 0; i < 8; i++) {
    const c = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
    const exists = await env.TRANSFER_KV.get(`code:${c}`);
    if (!exists) { code = c; break; }
  }
  if (!code) return json({ error: 'collision' }, 500);

  const TTL = 600; // 10 分钟
  await env.TRANSFER_KV.put(`code:${code}`, payload, { expirationTtl: TTL });

  return json({ code, expiresIn: TTL });
}