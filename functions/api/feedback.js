// POST /api/feedback — feedbackformulier op het einde van een e-learning.
// Bewaart de antwoorden in de database (tabel feedback); te bekijken in het beheer (kaart "Feedback e-learnings").
// Enkel wie een inhoudelijke vraag stelt, levert ook een mail op naar info@colleo.be, zodat die vraag niet blijft liggen.
import { appDb, json, sameOrigin, clean, validEmail, ELEARNINGS, adminEmail, currentUser } from "./_app.js";
import { stuurMail } from "./_mail.js";

const lang = (v, max) => String(v ?? "").trim().slice(0, max);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }

  const module = String(b.module || "");
  if (!ELEARNINGS[module]) return json({ error: "module" }, 400);
  const antwoorden = {};
  for (const [k, v] of Object.entries(b.antwoorden && typeof b.antwoorden === "object" ? b.antwoorden : {}).slice(0, 30)) {
    antwoorden[clean(k, 200)] = lang(v, 3000);
  }
  if (!Object.keys(antwoorden).length) return json({ error: "leeg" }, 400);
  const naam = clean(b.naam, 120) || null;
  const mail = clean(b.email, 160).toLowerCase();
  const email = validEmail(mail) ? mail : null;
  const vraag = lang(b.vraag, 3000) || null;
  const score = Number.isFinite(+b.score) ? Math.max(0, Math.min(100, Math.round(+b.score))) : null;
  const account = (await currentUser(request, env).catch(() => null)) || null;
  const id = crypto.randomUUID(), ts = Date.now();

  await d.prepare(
    `INSERT INTO feedback (id, ts, module, antwoorden, naam, email, vraag, score, account) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)`
  ).bind(id, ts, module, JSON.stringify(antwoorden), naam, email, vraag, score, account).run();

  if (vraag) {
    const titel = ELEARNINGS[module].naam;
    const wie = (naam || "Anoniem") + (email ? " <" + email + ">" : "");
    const text = `Nieuwe inhoudelijke vraag bij de e-learning "${titel}".\n\nVan: ${wie}\n\nVraag:\n${vraag}\n\nDe volledige feedback staat in het beheer: colleo.be/beheer (kaart "Feedback e-learnings").`;
    const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1b2436;max-width:560px"><p>Nieuwe inhoudelijke vraag bij de e-learning <b>${esc(titel)}</b>.</p><p><b>Van:</b> ${esc(wie)}</p><p style="white-space:pre-wrap;border-left:3px solid #3fc6a8;padding-left:12px">${esc(vraag)}</p><p style="color:#5b6577;font-size:13px">De volledige feedback staat in het beheer: colleo.be/beheer (kaart "Feedback e-learnings").</p></div>`;
    try { await stuurMail(env, { to: adminEmail(env), subject: "Vraag bij e-learning " + titel.split(":")[0] + (naam ? " – " + naam : ""), text, html }); } catch {}
  }
  return json({ ok: true });
}
