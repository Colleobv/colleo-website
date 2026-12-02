// POST /api/login-link { email } — stuurt een eenmalige inloglink naar een cursist.
// Antwoordt altijd hetzelfde, zodat niemand kan uitzoeken welke e-mailadressen bij ons bekend zijn.
import { appDb, json, sameOrigin, validEmail, adminEmail, maakInloglink } from "./_app.js";
import { stuurMail, inlogMail, mailKlaar } from "./_mail.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }
  const email = String(b.email || "").trim().toLowerCase();
  if (!validEmail(email)) return json({ error: "email", message: "Vul een geldig e-mailadres in." }, 422);
  if (email === adminEmail(env)) return json({ ok: true, admin: true });
  if (!mailKlaar(env)) return json({ ok: false, geenMail: true, message: "Inloggen per e-mail is nog niet actief. Mail ons op info@colleo.be, dan sturen we je een inloglink." }, 503);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);
  const bekend = await d.prepare(`SELECT voornaam FROM inschrijving WHERE email = ? AND status = 'betaald' ORDER BY ts DESC LIMIT 1`).bind(email).first();
  if (bekend) {
    const ww = b.doel === "wachtwoord";
    const link = await maakInloglink(d, request, email, 30, ww);
    await stuurMail(env, { to: email, ...inlogMail({ voornaam: bekend.voornaam, link, welkom: false, wachtwoord: ww }) });
  } else {
    await new Promise((r) => setTimeout(r, 400));
  }
  return json({ ok: true, message: b.doel === "wachtwoord" ? "Als dit e-mailadres bij ons gekend is, krijg je binnen enkele minuten een link om je wachtwoord te kiezen. Kijk ook even in je spam." : "Als dit e-mailadres bij ons gekend is, krijg je binnen enkele minuten een inloglink. Kijk ook even in je spam." });
}
