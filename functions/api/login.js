// POST /api/login  { email, password } — beheerlogin voor Jan en Koen.
// Andere e-mailadressen: cursist met e-mail + wachtwoord.
import { json, adminEmail, adminCookie, same, sameOrigin, appDb, checkWachtwoord, userCookie } from "./_app.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }
  const email = String(b.email || "").trim().toLowerCase();
  const password = String(b.password || "");

  if (email === adminEmail(env)) {
    if (!env.ADMIN_PASSWORD) return json({ error: "no_password", message: "Het beheerwachtwoord (ADMIN_PASSWORD) is nog niet ingesteld." }, 503);
    if (password && (await same(password, env.ADMIN_PASSWORD))) {
      return json({ ok: true, role: "admin", redirect: "/beheer" }, 200, { "Set-Cookie": await adminCookie(env) });
    }
    await new Promise((r) => setTimeout(r, 600)); // vertraagt het raden van wachtwoorden
    return json({ error: "auth", message: "E-mailadres of wachtwoord klopt niet." }, 401);
  }
  const d = await appDb(env);
  if (!d || !env.ADMIN_PASSWORD) return json({ error: "no_db" }, 503);
  const ok = password ? await checkWachtwoord(d, email, password) : null;
  if (ok) return json({ ok: true, role: "cursist", redirect: "/portaal" }, 200, { "Set-Cookie": await userCookie(env, email) });
  await new Promise((r) => setTimeout(r, 600));
  if (ok === null) return json({ error: "geen_wachtwoord", message: "Voor dit e-mailadres is nog geen wachtwoord ingesteld. Klik hieronder op \"Wachtwoord vergeten of nog geen wachtwoord\" om er een te kiezen." }, 401);
  return json({ error: "auth", message: "E-mailadres of wachtwoord klopt niet." }, 401);
}
