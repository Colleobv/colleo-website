// GET /api/data — gegevens + voortgang van de ingelogde cursist
// PUT /api/data { sleutel, waarde } — voortgang bewaren op de server
import { appDb, json, sameOrigin, currentUser, cursistInfo, DATA_SLEUTEL } from "./_app.js";

export async function onRequestGet({ request, env }) {
  const email = await currentUser(request, env);
  if (!email) return json({ error: "auth" }, 401);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);
  return json(await cursistInfo(d, email));
}

export async function onRequestPut({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  const email = await currentUser(request, env);
  if (!email) return json({ error: "auth" }, 401);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }
  const items = Array.isArray(b.items) ? b.items : [b];
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);
  for (const it of items.slice(0, 20)) {
    const k = String(it.sleutel || "");
    if (!DATA_SLEUTEL(k)) continue;
    if (it.waarde === null) { await d.prepare(`DELETE FROM gebruiker_data WHERE email = ? AND sleutel = ?`).bind(email, k).run(); continue; }
    const v = String(it.waarde ?? "");
    if (v.length > 200000) return json({ error: "te_groot" }, 413);
    await d.prepare(`INSERT INTO gebruiker_data (email, sleutel, waarde, ts) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(email, sleutel) DO UPDATE SET waarde = excluded.waarde, ts = excluded.ts`).bind(email, k, v, Date.now()).run();
  }
  return json({ ok: true });
}
