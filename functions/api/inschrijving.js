// POST /api/inschrijving — slaat een inschrijving op (JSON of formulier).
import { appDb, json, OPLEIDINGEN, sameOrigin, clean, digits, validEmail, validKbo, fmtKbo, fmtRiziv } from "./_app.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  const type = request.headers.get("Content-Type") || "";
  let b = {};
  try {
    b = type.includes("application/json") ? await request.json() : Object.fromEntries(await request.formData());
  } catch { return json({ error: "body" }, 400); }

  if (b.website) return json({ ok: true }); // honeypot: bots vullen dit verborgen veld in

  const opleiding = OPLEIDINGEN[b.opleiding] ? b.opleiding : "jaartraject";
  const r = {
    voornaam: clean(b.voornaam, 80),
    achternaam: clean(b.achternaam, 80),
    email: clean(b.email, 160).toLowerCase(),
    telefoon: clean(b.telefoon, 30),
    riziv: digits(b.riziv),
    factuur_type: b.factuur_type === "onderneming" ? "onderneming" : "prive",
    bedrijf: clean(b.bedrijf, 120),
    ondernemingsnr: digits(b.ondernemingsnr),
    straat: clean(b.straat, 160),
    postcode: clean(b.postcode, 10),
    gemeente: clean(b.gemeente, 80),
    land: clean(b.land, 40) || "België",
  };

  const errors = {};
  if (!r.voornaam) errors.voornaam = "Vul je voornaam in.";
  if (!r.achternaam) errors.achternaam = "Vul je achternaam in.";
  if (!validEmail(r.email)) errors.email = "Vul een geldig e-mailadres in.";
  if (r.riziv.length !== 11) errors.riziv = "Een RIZIV-nummer heeft 11 cijfers (bv. 5-12345-67-527).";
  else if (!/^[57]/.test(r.riziv)) errors.riziv = "Het RIZIV-nummer van een kinesitherapeut begint met 5 (of 7). Kijk het even na op je RIZIV-erkenning.";
  if (!r.straat) errors.straat = "Vul je straat en huisnummer in.";
  if (!r.postcode) errors.postcode = "Vul je postcode in.";
  if (!r.gemeente) errors.gemeente = "Vul je gemeente in.";
  if (r.factuur_type === "onderneming") {
    if (!r.bedrijf) errors.bedrijf = "Vul de naam van je onderneming in.";
    if (!validKbo(r.ondernemingsnr)) errors.ondernemingsnr = "Dit ondernemingsnummer klopt niet (10 cijfers, bv. 0123.456.749).";
  } else {
    r.bedrijf = ""; r.ondernemingsnr = "";
  }
  if (Object.keys(errors).length) return json({ error: "invalid", errors }, 422);

  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);

  const id = crypto.randomUUID();
  await d.prepare(
    `INSERT INTO inschrijving (id, ts, opleiding, voornaam, achternaam, email, telefoon, riziv, factuur_type, bedrijf, ondernemingsnr, straat, postcode, gemeente, land, bedrag, status)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,'nieuw')`
  ).bind(
    id, Date.now(), opleiding, r.voornaam, r.achternaam, r.email, r.telefoon || null, fmtRiziv(r.riziv), r.factuur_type,
    r.bedrijf || null, r.ondernemingsnr ? fmtKbo(r.ondernemingsnr) : null, r.straat, r.postcode, r.gemeente, r.land,
    OPLEIDINGEN[opleiding].prijs * 100
  ).run();

  return json({ ok: true, id });
}
