// GET  /api/beheer            — alle inschrijvingen + totalen (enkel beheer)
// POST /api/beheer {id, status?, opmerking?} — status of notitie aanpassen
import { appDb, json, isAdmin, sameOrigin, clean, OPLEIDINGEN } from "./_app.js";

const STATUSSEN = ["nieuw", "betaald", "geannuleerd"];

export async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return json({ error: "auth" }, 401);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db", message: "De database (STATS_DB) is niet gekoppeld." }, 503);
  const { results } = await d.prepare(`SELECT * FROM inschrijving ORDER BY ts DESC LIMIT 5000`).all();
  return json({ opleidingen: OPLEIDINGEN, statussen: STATUSSEN, inschrijvingen: results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  if (!(await isAdmin(request, env))) return json({ error: "auth" }, 401);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }
  const id = String(b.id || "");
  if (!id) return json({ error: "id" }, 400);
  const sets = [], args = [];
  if (b.status !== undefined) {
    if (!STATUSSEN.includes(b.status)) return json({ error: "status" }, 400);
    sets.push("status = ?"); args.push(b.status);
  }
  if (b.opmerking !== undefined) { sets.push("opmerking = ?"); args.push(clean(b.opmerking, 1000) || null); }
  if (!sets.length) return json({ error: "niets" }, 400);
  sets.push("gewijzigd = ?"); args.push(Date.now());
  const res = await d.prepare(`UPDATE inschrijving SET ${sets.join(", ")} WHERE id = ?`).bind(...args, id).run();
  if (!res.meta?.changes) return json({ error: "onbekend" }, 404);
  const row = await d.prepare(`SELECT * FROM inschrijving WHERE id = ?`).bind(id).first();
  return json({ ok: true, inschrijving: row });
}
