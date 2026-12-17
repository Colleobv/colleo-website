// Online betalen (Mollie) en automatische facturen (Billit, via Peppol of e-mail).
//
// Instellen in Cloudflare → Workers & Pages → colleo → Settings → Variables and Secrets:
//   MOLLIE_API_KEY    (Secret)  live_… (of test_… om te testen). Zolang dit ontbreekt, werkt inschrijven
//                               zoals vroeger: geen online betaling, je zet de inschrijving zelf op "Betaald".
//   BILLIT_API_KEY    (Secret)  API-sleutel uit Billit (Profiel → API-sleutels).
//   BILLIT_PARTY_ID   (Text)    het nummer van het bedrijf Colleo BV in Billit.
//   BILLIT_BASE_URL   (Text)    optioneel: https://api.sandbox.billit.be om eerst in de testomgeving te werken.
//   BILLIT_VERMELDING (Text)    optioneel: andere btw-vermelding op de factuur (zie VERMELDING hieronder).
//   COLLEO_IBAN       (Text)    rekeningnummer voor betalen met overschrijving, bv. BE00 0000 0000 0000.
//                               Zolang dit ontbreekt, kan de klant enkel online (Bancontact) betalen.
//   MOLLIE_METHODS    (Text)    optioneel: betaalmethodes bij Mollie, gescheiden door komma's (standaard: bancontact).
// Zolang de Billit-sleutels ontbreken, wordt er geen factuur gemaakt (de betaling zelf werkt wel).
import { OPLEIDINGEN, ELEARNINGS, geefToegang, maakInloglink, digits, adminEmail } from "./_app.js";
import { stuurMail, inlogMail, overschrijvingMail, mailKlaar } from "./_mail.js";

export const mollieKlaar = (env) => !!env.MOLLIE_API_KEY;
export const billitKlaar = (env) => !!(env.BILLIT_API_KEY && env.BILLIT_PARTY_ID);
export const overschrijvingKlaar = (env) => !!String(env.COLLEO_IBAN || "").trim();
export const BETAALTERMIJN = 14; // dagen, bij overschrijving

// Welke betaalwijzen de klant kan kiezen.
export const betaalopties = (env) => ({ online: mollieKlaar(env), overschrijving: overschrijvingKlaar(env) });

// Gestructureerde mededeling (+++123/4567/89012+++): 10 cijfers + controlegetal modulo 97.
export function maakMededeling() {
  const r = crypto.getRandomValues(new Uint32Array(2));
  const basis = String((r[0] % 100000) * 100000 + (r[1] % 100000)).padStart(10, "0");
  const c = Number(BigInt(basis) % 97n) || 97;
  const n = basis + String(c).padStart(2, "0");
  return `+++${n.slice(0, 3)}/${n.slice(3, 7)}/${n.slice(7)}+++`;
}
const fmtIban = (v) => String(v || "").replace(/\s+/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();
const euroTekst = (cent) => "€ " + (cent / 100).toFixed(2).replace(".", ",");

// Zolang Colleo onder de vrijstellingsregeling voor kleine ondernemingen valt: 0% btw met deze vermelding.
// Is de inschrijving met btw gemaakt (kolom btw, zie BTW in _app.js), dan komt er 21% btw op de factuur en vervalt deze vermelding.
const VERMELDING = "Bijzondere vrijstellingsregeling kleine ondernemingen (art. 56bis WBTW). Btw niet van toepassing.";

// ---- Mollie ----
async function mollie(env, method, pad, body) {
  const r = await fetch("https://api.mollie.com/v2" + pad, {
    method,
    headers: { Authorization: "Bearer " + env.MOLLIE_API_KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Mollie " + r.status + ": " + (j.detail || j.title || "fout"));
  return j;
}

// Maakt een betaling aan voor een inschrijving en geeft de betaallink terug.
export async function maakBetaling(env, d, request, row) {
  const origin = new URL(request.url).origin;
  const p = await mollie(env, "POST", "/payments", {
    amount: { currency: "EUR", value: (row.bedrag / 100).toFixed(2) },
    description: ("Colleo – " + (OPLEIDINGEN[row.opleiding]?.naam || row.opleiding)).slice(0, 255),
    redirectUrl: `${origin}/betaald?id=${encodeURIComponent(row.id)}`,
    webhookUrl: `${origin}/api/mollie`,
    locale: "nl_BE",
    method: String(env.MOLLIE_METHODS || "bancontact").split(",").map((x) => x.trim()).filter(Boolean),
    metadata: { inschrijving: row.id },
  });
  await d.prepare(`UPDATE inschrijving SET mollie_id = ?, gewijzigd = ? WHERE id = ?`).bind(p.id, Date.now(), row.id).run();
  return p._links?.checkout?.href || null;
}

// Haalt de betaling op bij Mollie (zo weten we zeker dat de melding echt is).
export const haalBetaling = (env, id) => mollie(env, "GET", "/payments/" + encodeURIComponent(id));

// ---- na betaling: toegang, welkomstmail, factuur ----
// Wordt gebruikt door de Mollie-melding én door het beheer ("Betaald"). Geeft { mail, factuur } terug.
// Particulieren krijgen de factuur als bijlage bij deze welkomstmail (geen aparte mail van Billit meer).
export async function naBetaling(env, d, request, row, { factuur = true } = {}) {
  const items = await geefToegang(d, row);
  // Toegang is gegeven: melding naar Colleo (info@colleo.be). Mag nooit de rest tegenhouden.
  try { await meldNieuweDeelnemer(env, row, items); } catch {}
  let mail = null, fact = null;
  if (factuur && billitKlaar(env) && !row.factuur_id) fact = await maakFactuur(env, d, row, { zelfMailen: mailKlaar(env) });
  if (mailKlaar(env)) {
    const link = await maakInloglink(d, request, row.email, 7 * 24 * 60, true);
    const namen = [OPLEIDINGEN[row.opleiding]?.naam, ...items.map((x) => "E-learning: " + ELEARNINGS[x].naam)].filter((v, i, a) => v && a.indexOf(v) === i);
    const pdf = fact?.pdf || null;
    try {
      mail = await stuurMail(env, { to: row.email, ...inlogMail({ voornaam: row.voornaam, link, welkom: true, items: namen, factuur: !!pdf }), bijlagen: pdf ? [pdf] : [] });
    } catch (e) { mail = { ok: false, reden: e.message }; }
    if (pdf && !mail?.ok) await stuurFactuurViaBillit(env, d, row, fact.id); // mail mislukt: Billit verstuurt de factuur toch
  }
  if (fact) delete fact.pdf;
  return { mail, factuur: fact };
}

// Melding aan Colleo zodra een betaalde inschrijving toegang tot het portaal heeft.
const escH = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function meldNieuweDeelnemer(env, row, items) {
  if (!mailKlaar(env)) return;
  const naam = `${row.voornaam || ""} ${row.achternaam || ""}`.trim() || row.email;
  const wat = [OPLEIDINGEN[row.opleiding]?.naam || row.opleiding, ...items.map((x) => "E-learning: " + (ELEARNINGS[x]?.naam || x))]
    .filter((v, i, a) => v && a.indexOf(v) === i);
  const betaald = row.betaalwijze === "overschrijving" ? "overschrijving" : row.mollie_id ? "online (Bancontact)" : "manueel op Betaald gezet";
  const regels = [
    ["Naam", naam],
    ["E-mail", row.email],
    ["RIZIV", row.riziv || "–"],
    ...(row.factuur_type === "onderneming" && row.bedrijf ? [["Bedrijf", row.bedrijf]] : []),
    ["Bedrag", euroTekst(Number(row.bedrag) || 0)],
    ["Betaald via", betaald],
  ];
  const text = `Nieuwe deelnemer: ${naam} heeft betaald en heeft nu toegang tot het portaal.\n\n`
    + regels.map(([k, v]) => `${k}: ${v}`).join("\n")
    + `\n\nToegang tot:\n` + wat.map((w) => "- " + w).join("\n")
    + `\n\nAlle inschrijvingen staan in het beheer: colleo.be/beheer`;
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1b2436;max-width:560px">`
    + `<p><b>${escH(naam)}</b> heeft betaald en heeft nu toegang tot het portaal.</p>`
    + `<table style="border-collapse:collapse">` + regels.map(([k, v]) => `<tr><td style="padding:2px 16px 2px 0;color:#5b6577">${escH(k)}</td><td>${escH(v)}</td></tr>`).join("") + `</table>`
    + `<p style="margin-bottom:4px"><b>Toegang tot</b></p><ul style="margin-top:0">` + wat.map((w) => `<li>${escH(w)}</li>`).join("") + `</ul>`
    + `<p style="color:#5b6577;font-size:13px">Alle inschrijvingen staan in het beheer: colleo.be/beheer</p></div>`;
  await stuurMail(env, { to: adminEmail(env), subject: "Nieuwe deelnemer – " + naam + " – " + (wat[0] || "Colleo"), text, html });
}

// ---- Billit ----
async function billit(env, method, pad, body, idem) {
  const base = (env.BILLIT_BASE_URL || "https://api.billit.be").replace(/\/+$/, "");
  const h = { ApiKey: env.BILLIT_API_KEY, PartyID: String(env.BILLIT_PARTY_ID), Accept: "application/json", "Content-Type": "application/json" };
  if (idem) h["Idempotent-Key"] = idem;
  const r = await fetch(base + pad, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) {
    const msg = j && Array.isArray(j.errors) ? j.errors.map((e) => e.Code || e.Description || JSON.stringify(e)).join(", ") : t.slice(0, 200);
    throw new Error("Billit " + r.status + ": " + msg);
  }
  return j;
}

// Splitst "Kerkstraat 12 bus 3" in straat, nummer en bus.
function splitAdres(s) {
  const m = /^(.*?)[\s,]+(\d+[a-zA-Z]?)(?:\s*(?:bus|b|\/)\s*(\S+))?$/.exec(String(s || "").trim());
  return m ? { Street: m[1], StreetNumber: m[2], Box: m[3] || undefined } : { Street: s };
}
const LAND = { "belgië": "BE", belgie: "BE", belgium: "BE", nederland: "NL", "the netherlands": "NL", frankrijk: "FR", france: "FR", luxemburg: "LU", duitsland: "DE" };

export function factuurBody(row, env = {}) {
  const dag = (ms) => new Date(ms).toISOString().slice(0, 10);
  const nu = Date.now();
  const onderneming = row.factuur_type === "onderneming";
  const naam = onderneming ? row.bedrijf : `${row.voornaam} ${row.achternaam}`;
  const land = LAND[String(row.land || "").trim().toLowerCase()] || "BE";
  const kbo = digits(row.ondernemingsnr);
  const overschr = row.betaalwijze === "overschrijving";
  const btw = Number(row.btw) || 0; // btw-percentage bij inschrijving vastgelegd (0 = vrijstellingsregeling)
  const betaalTekst = overschr
    ? ` Te betalen binnen ${BETAALTERMIJN} dagen op ${fmtIban(env.COLLEO_IBAN)} (Colleo BV) met mededeling ${row.mededeling}.`
    : " Betaald online via Mollie" + (row.mollie_id ? ` (${row.mollie_id})` : "") + ".";
  return {
    OrderType: "Invoice",
    OrderDirection: "Income",
    OrderDate: dag(nu),
    ExpiryDate: dag(overschr ? nu + BETAALTERMIJN * 86400000 : nu), // online: al betaald
    ...(overschr && row.mededeling ? { PaymentReference: row.mededeling } : {}),
    Reference: row.id.slice(0, 8),
    OrderTitle: OPLEIDINGEN[row.opleiding]?.naam || row.opleiding,
    Comments: btw ? betaalTekst.trim() : (env.BILLIT_VERMELDING || VERMELDING) + betaalTekst,
    Customer: {
      Name: naam,
      PartyType: "Customer",
      Email: row.email,
      Language: "NL",
      ...(onderneming && kbo ? { VATNumber: "BE" + kbo } : {}),
      Addresses: [{ AddressType: "InvoiceAddress", Name: naam, ...splitAdres(row.straat), Zipcode: row.postcode, City: row.gemeente, CountryCode: land }],
    },
    OrderLines: [{
      Quantity: 1,
      UnitPriceExcl: btw ? Math.round(row.bedrag * 100 / (100 + btw)) / 100 : row.bedrag / 100,
      Description: OPLEIDINGEN[row.opleiding]?.naam || row.opleiding,
      DescriptionExtended: `Deelnemer: ${row.voornaam} ${row.achternaam}${row.riziv ? " · RIZIV " + row.riziv : ""}`,
      VATPercentage: btw,
    }],
  };
}

// Haalt de PDF van een factuur op in Billit. Billit maakt de PDF soms pas na een paar seconden, dus we proberen enkele keren.
async function haalFactuurPdf(env, id) {
  for (let poging = 0; poging < 4; poging++) {
    if (poging) await new Promise((r) => setTimeout(r, 2000));
    try {
      const o = await billit(env, "GET", "/v1/orders/" + encodeURIComponent(id));
      const f = o?.OrderPDF;
      let inhoud = f?.FileContent, naam = f?.FileName;
      if (!inhoud && f?.FileID) {
        const file = await billit(env, "GET", "/v1/files/" + encodeURIComponent(f.FileID));
        inhoud = file?.FileContent; naam = naam || file?.FileName;
      }
      if (inhoud) return { naam: naam || `Factuur_${o?.OrderNumber || id}.pdf`, type: "application/pdf", base64: inhoud };
    } catch {}
  }
  return null;
}

async function stuurFactuurViaBillit(env, d, row, id) {
  try {
    await billit(env, "POST", "/v1/orders/commands/send", { Transporttype: "SMTP", OrderIDs: [Number(id)] }, "colleo-verstuur-" + row.id);
    return true;
  } catch (e) {
    await notitie(d, row.id, `Factuur ${id} aangemaakt in Billit, maar versturen lukte niet (${e.message}). Verstuur ze zelf in Billit.`);
    return false;
  }
}

// Maakt de factuur in Billit en verstuurt ze: via Peppol voor een onderneming.
// Voor een particulier: met zelfMailen haalt ze de PDF op, die met onze eigen mail meegaat (resultaat.pdf);
// lukt dat niet, of zonder zelfMailen, dan verstuurt Billit ze per e-mail.
export async function maakFactuur(env, d, row, { zelfMailen = false } = {}) {
  try {
    const orderId = await billit(env, "POST", "/v1/orders", factuurBody(row, env), "colleo-factuur-" + row.id);
    const id = typeof orderId === "object" && orderId ? (orderId.OrderID || orderId.id) : orderId;
    await d.prepare(`UPDATE inschrijving SET factuur_id = ?, gewijzigd = ? WHERE id = ?`).bind(String(id), Date.now(), row.id).run();
    // Online betaald (Mollie): factuur in Billit meteen op "betaald" zetten vóór het versturen,
    // anders vraagt de mail van Billit de klant om nog eens over te schrijven.
    if (row.betaalwijze !== "overschrijving" && row.status === "betaald") {
      try {
        await billit(env, "PATCH", "/v1/orders/" + encodeURIComponent(id), { Paid: true, PaidDate: new Date().toISOString().slice(0, 10) });
      } catch (e) {
        await notitie(d, row.id, `Factuur ${id} kon niet automatisch op betaald gezet worden in Billit (${e.message}). Zet ze zelf op betaald.`);
      }
    }
    if (row.factuur_type === "onderneming") {
      try {
        await billit(env, "POST", "/v1/orders/commands/send", { Transporttype: "Peppol", OrderIDs: [Number(id)] }, "colleo-verstuur-" + row.id);
        return { ok: true, id: String(id), verstuurd: "Peppol" };
      } catch (e) {
        await notitie(d, row.id, `Factuur ${id} aangemaakt in Billit, maar versturen via Peppol lukte niet (${e.message}). Verstuur ze zelf in Billit.`);
        return { ok: false, id: String(id), fout: e.message };
      }
    }
    if (zelfMailen) {
      const pdf = await haalFactuurPdf(env, id);
      if (pdf) {
        try { await billit(env, "PATCH", "/v1/orders/" + encodeURIComponent(id), { IsSent: true }); } catch {}
        return { ok: true, id: String(id), verstuurd: "bijlage bij onze mail", pdf };
      }
      await notitie(d, row.id, `PDF van factuur ${id} kon niet opgehaald worden; Billit verstuurt ze apart per e-mail.`);
    }
    const ok = await stuurFactuurViaBillit(env, d, row, id);
    return { ok, id: String(id), verstuurd: ok ? "e-mail (Billit)" : null };
  } catch (e) {
    await notitie(d, row.id, `Automatische factuur lukte niet (${e.message}). Maak ze zelf in Billit.`);
    return { ok: false, fout: e.message };
  }
}

async function notitie(d, id, tekst) {
  const r = await d.prepare(`SELECT opmerking FROM inschrijving WHERE id = ?`).bind(id).first();
  const nieuw = [r?.opmerking, `[${new Date().toISOString().slice(0, 10)}] ${tekst}`].filter(Boolean).join("\n").slice(0, 1000);
  await d.prepare(`UPDATE inschrijving SET opmerking = ? WHERE id = ?`).bind(nieuw, id).run();
}

// ---- betalen met overschrijving ----
// Bij inschrijving: mededeling maken, factuur (met die mededeling) meteen versturen via Billit en een mail met de betaalgegevens.
// Is de overschrijving binnen en zet Billit de factuur op "betaald", dan volgt de rest vanzelf (zie controleerOverschrijvingen).
export async function startOverschrijving(env, d, request, row) {
  const mededeling = maakMededeling();
  await d.prepare(`UPDATE inschrijving SET betaalwijze = 'overschrijving', mededeling = ?, gewijzigd = ? WHERE id = ?`).bind(mededeling, Date.now(), row.id).run();
  const r = { ...row, betaalwijze: "overschrijving", mededeling };
  const info = { iban: fmtIban(env.COLLEO_IBAN), mededeling, bedrag: euroTekst(row.bedrag), dagen: BETAALTERMIJN };
  let factuur = null;
  if (billitKlaar(env)) factuur = await maakFactuur(env, d, r, { zelfMailen: mailKlaar(env) });
  const pdf = factuur?.pdf || null;
  if (factuur) delete factuur.pdf;
  if (mailKlaar(env)) {
    let m = null;
    try { m = await stuurMail(env, { to: row.email, ...overschrijvingMail({ voornaam: row.voornaam, naam: OPLEIDINGEN[row.opleiding]?.naam || row.opleiding, ...info, factuur: !!pdf }), bijlagen: pdf ? [pdf] : [] }); } catch {}
    if (pdf && !m?.ok) await stuurFactuurViaBillit(env, d, r, factuur.id);
  }
  return { ...info, factuur };
}

// Kijkt in Billit welke facturen van openstaande overschrijvingen intussen betaald zijn.
// Wordt opgeroepen door de Billit-melding (webhook) en door de knop in het beheer. Geeft het aantal nieuwe betalingen terug.
export async function controleerOverschrijvingen(env, d, request, orderIds = null) {
  if (!billitKlaar(env)) return { gecontroleerd: 0, betaald: 0 };
  let sql = `SELECT * FROM inschrijving WHERE status = 'nieuw' AND betaalwijze = 'overschrijving' AND factuur_id IS NOT NULL`;
  const args = [];
  if (orderIds && orderIds.length) { sql += ` AND factuur_id IN (${orderIds.map(() => "?").join(",")})`; args.push(...orderIds.map(String)); }
  const { results } = await d.prepare(sql + ` LIMIT 200`).bind(...args).all();
  let betaald = 0;
  for (const row of results || []) {
    let o = null;
    try { o = await billit(env, "GET", "/v1/orders/" + encodeURIComponent(row.factuur_id)); } catch { continue; }
    if (!o || o.Paid !== true) continue;
    const res = await d.prepare(`UPDATE inschrijving SET status = 'betaald', gewijzigd = ? WHERE id = ? AND status = 'nieuw'`).bind(Date.now(), row.id).run();
    if (res.meta?.changes) { await naBetaling(env, d, request, { ...row, status: "betaald" }, { factuur: false }); betaald++; }
  }
  return { gecontroleerd: (results || []).length, betaald };
}

// Meldt de site eenmalig aan bij Billit, zodat Billit laat weten wanneer een factuur wijzigt (bv. betaald).
export async function koppelBillitMelding(env, request) {
  const url = new URL("/api/billit", request.url).toString();
  return billit(env, "POST", "/v1/webhooks", { EntityType: "Order", WebhookURL: url }, "colleo-webhook-" + url);
}
