// Gedeelde logica voor inschrijvingen en het beheerportaal.
// Database: dezelfde Cloudflare D1-koppeling als de statistieken ("STATS_DB"); tabellen worden automatisch aangemaakt.
// Beheerlogin: e-mail ADMIN_EMAIL (standaard info@colleo.be) + wachtwoord in het geheim ADMIN_PASSWORD (nooit in de code).

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS inschrijving (
    id TEXT PRIMARY KEY,
    ts INTEGER NOT NULL,
    opleiding TEXT NOT NULL,
    voornaam TEXT NOT NULL,
    achternaam TEXT NOT NULL,
    email TEXT NOT NULL,
    telefoon TEXT,
    riziv TEXT,
    factuur_type TEXT NOT NULL,
    bedrijf TEXT,
    ondernemingsnr TEXT,
    straat TEXT,
    postcode TEXT,
    gemeente TEXT,
    land TEXT,
    bedrag INTEGER,
    status TEXT NOT NULL DEFAULT 'nieuw',
    opmerking TEXT,
    mollie_id TEXT,
    factuur_id TEXT,
    gewijzigd INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS inschrijving_ts ON inschrijving(ts)`,
  `CREATE INDEX IF NOT EXISTS inschrijving_email ON inschrijving(email)`,
  `CREATE TABLE IF NOT EXISTS toegang (
    email TEXT NOT NULL,
    item TEXT NOT NULL,
    tot INTEGER NOT NULL,
    inschrijving_id TEXT NOT NULL,
    ts INTEGER NOT NULL,
    PRIMARY KEY (email, item, inschrijving_id)
  )`,
  `CREATE TABLE IF NOT EXISTS gebruiker_data (
    email TEXT NOT NULL,
    sleutel TEXT NOT NULL,
    waarde TEXT,
    ts INTEGER NOT NULL,
    PRIMARY KEY (email, sleutel)
  )`,
  `CREATE TABLE IF NOT EXISTS wachtwoord (
    email TEXT PRIMARY KEY,
    hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    iter INTEGER NOT NULL,
    ts INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS webinar_link (
    sessie TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    ts INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS herinnering (
    inschrijving_id TEXT NOT NULL,
    sessie TEXT NOT NULL,
    email TEXT NOT NULL,
    ts INTEGER NOT NULL,
    PRIMARY KEY (inschrijving_id, sessie)
  )`,
  `CREATE TABLE IF NOT EXISTS feedback (
    id TEXT PRIMARY KEY,
    ts INTEGER NOT NULL,
    module TEXT NOT NULL,
    antwoorden TEXT NOT NULL,
    naam TEXT,
    email TEXT,
    vraag TEXT,
    score INTEGER,
    account TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS feedback_ts ON feedback(ts)`,
  `CREATE TABLE IF NOT EXISTS login_token (
    hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    exp INTEGER NOT NULL,
    gebruikt INTEGER
  )`,
];
// Kolommen die later bijkwamen (ALTER faalt als de kolom al bestaat; dat is ok).
const MIGRATIES = [`ALTER TABLE inschrijving ADD COLUMN keuze TEXT`, `ALTER TABLE inschrijving ADD COLUMN betaalwijze TEXT`, `ALTER TABLE inschrijving ADD COLUMN mededeling TEXT`, `ALTER TABLE inschrijving ADD COLUMN btw INTEGER`];

let ready = false;
export async function appDb(env) {
  const d = env.STATS_DB;
  if (!d) return null;
  if (!ready) {
    await d.batch(SCHEMA.map((s) => d.prepare(s)));
    for (const m of MIGRATIES) { try { await d.prepare(m).run(); } catch {} }
    ready = true;
  }
  return d;
}

export function json(data, status = 200, extra = {}) {
  const h = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  for (const [k, v] of Object.entries(extra)) {
    if (Array.isArray(v)) v.forEach((x) => h.append(k, x));
    else h.set(k, v);
  }
  return new Response(JSON.stringify(data), { status, headers: h });
}

// ---- Aanbod ----
// Alle prijzen in euro; de server bepaalt het bedrag, niet de browser. Pas prijzen enkel hier aan.
export const OPLEIDINGSJAAR = 2027;
export const NODIG_NE = 40;        // Pro-Q-Kine: navormingseenheden per jaar
export const MAX_ELEARNING_NE = 24; // Pro-Q-Kine: maximum via e-learning per jaar
export const PRIJS = { jaartraject: 850, elearning: 95, sessie: 250 };

// ---- Btw ----
// Colleo valt onder de vrijstellingsregeling kleine ondernemingen (art. 56bis WBTW) tot de omzet €25.000 haalt.
// Vanaf dan zijn alle prijzen hierboven exclusief btw en komt er automatisch 21% btw bij (bv. €850 + 21% = €1.028,50).
// De omzet = som van alle betaalde inschrijvingen (exclusief btw). Manueel forceren kan met de variabele
// BTW_PLICHTIG in Cloudflare: "ja" (altijd btw) of "nee" (nooit btw). Leeg = automatisch volgens de omzet.
export const BTW = { tarief: 21, drempel: 25000 };
export async function btwStatus(env, d) {
  const uit = { tarief: BTW.tarief, drempel: BTW.drempel };
  const v = String(env.BTW_PLICHTIG || "").trim().toLowerCase();
  if (["ja", "1", "true"].includes(v)) return { ...uit, plichtig: true };
  if (["nee", "0", "false"].includes(v)) return { ...uit, plichtig: false };
  if (!d) return { ...uit, plichtig: false };
  try {
    const r = await d.prepare(`SELECT COALESCE(SUM(CASE WHEN COALESCE(btw, 0) > 0 THEN bedrag * 100.0 / (100 + btw) ELSE bedrag END), 0) AS omzet FROM inschrijving WHERE status = 'betaald'`).first();
    return { ...uit, plichtig: Number(r?.omzet || 0) >= BTW.drempel * 100 };
  } catch { return { ...uit, plichtig: false }; }
}
// Te betalen bedrag in cent, met btw erbij als Colleo btw-plichtig is.
export const bedragMetBtw = (prijs, st) => Math.round(prijs * 100 * (st?.plichtig ? (100 + st.tarief) / 100 : 1));

export const ELEARNINGS = {
  finance: { naam: "Organisatie van de praktijk – personal finance", ne: 8, pad: "/elearning-finance" },
  voeding: { naam: "Voeding in sport, revalidatie en herstel", ne: 8, pad: "/elearning-voeding" },
  pijn: { naam: "Complexe pijn: begrijpen en in beweging brengen", ne: 8, pad: "/elearning-pijn" },
};
// Per opleiding later aan te vullen: slides: "https://…" (link naar de slides, verschijnt dan in het portaal).
export const SESSIES = {
  1: { naam: "Manuele Therapie Refresher: Cx en Tx", datum: "di 13 april 2027", dag: "2027-04-13", ne: 8 },
  2: { naam: "BPPV, duizeligheid & Ucx-hoofdpijn", datum: "di 11 mei 2027", dag: "2027-05-11", ne: 8 },
  3: { naam: "Oefentherapie onderste lidmaat", datum: "di 8 juni 2027", dag: "2027-06-08", ne: 8 },
  4: { naam: "TMJ & kaakproblemen", datum: "di 21 september 2027", dag: "2027-09-21", ne: 8 },
  5: { naam: "Understand Your Numbers – Boekhouden voor zorgverleners", datum: "di 9 november 2027", dag: "2027-11-09", ne: 8, enkelOnline: true },
};
// Locatie van de fysieke opleidingen.
export const LOCATIE = { naam: "Bodyworld", adres: "Tinstraat 42, 2580 Putte", kaart: "https://www.google.com/maps/search/?api=1&query=Bodyworld%2C+Tinstraat+42%2C+2580+Putte" };
export const VORMEN = { fysiek: "Fysiek in Putte (Bodyworld)", online: "Live online (webinar)" };

// Wat je kan kopen: "jaartraject", "elearning-<id>" of "sessie-<nr>".
export const OPLEIDINGEN = {
  jaartraject: { naam: `Jaartraject ${OPLEIDINGSJAAR} (keuze tot ${NODIG_NE} punten + 2 peer reviews)`, prijs: PRIJS.jaartraject },
  ...Object.fromEntries(Object.entries(ELEARNINGS).map(([k, e]) => [`elearning-${k}`, { naam: `E-learning: ${e.naam}`, prijs: PRIJS.elearning, elearning: k }])),
  ...Object.fromEntries(Object.entries(SESSIES).map(([k, x]) => [`sessie-${k}`, { naam: `Live opleiding: ${x.naam} (${x.datum})`, prijs: PRIJS.sessie, sessie: k }])),
};

// Keuze bij het jaartraject: { elearnings: ["finance", ...], sessies: { "1": "fysiek" | "online", ... } }
export function checkKeuze(raw) {
  let k = raw;
  if (typeof k === "string") { try { k = JSON.parse(k); } catch { k = null; } }
  if (!k || typeof k !== "object") return { error: "Maak je keuze uit de e-learnings en live opleidingen." };
  const el = [...new Set((Array.isArray(k.elearnings) ? k.elearnings : []).filter((x) => ELEARNINGS[x]))];
  const se = {};
  for (const [nr, vorm] of Object.entries(k.sessies || {})) if (SESSIES[nr] && VORMEN[vorm]) se[nr] = SESSIES[nr].enkelOnline ? "online" : vorm;
  const neEl = el.reduce((s, x) => s + ELEARNINGS[x].ne, 0);
  const neSe = Object.keys(se).reduce((s, x) => s + SESSIES[x].ne, 0);
  const neElTelt = Math.min(neEl, MAX_ELEARNING_NE);
  if (neElTelt + neSe < NODIG_NE) return { error: `Met deze keuze kom je aan ${neElTelt + neSe} punten. Je hebt er ${NODIG_NE} nodig (via e-learning tellen er maximaal ${MAX_ELEARNING_NE} mee).` };
  return { keuze: { elearnings: el, sessies: se, punten: neElTelt + neSe } };
}

// Einde van de toegang: 31 december 23u59 (Brusselse tijd) van het gegeven jaar.
export const eindeJaar = (jaar) => Date.UTC(jaar, 11, 31, 22, 59, 59);

// Toegang toekennen zodra een inschrijving betaald is.
export async function geefToegang(d, row) {
  const items = [];
  let tot;
  if (row.opleiding === "jaartraject") {
    let k = {}; try { k = JSON.parse(row.keuze || "{}"); } catch {}
    (k.elearnings || []).forEach((x) => items.push(x));
    tot = eindeJaar(OPLEIDINGSJAAR);
  } else if (OPLEIDINGEN[row.opleiding]?.elearning) {
    items.push(OPLEIDINGEN[row.opleiding].elearning);
    tot = eindeJaar(new Date().getUTCFullYear());
  }
  for (const item of items) {
    await d.prepare(`INSERT OR REPLACE INTO toegang (email, item, tot, inschrijving_id, ts) VALUES (?1, ?2, ?3, ?4, ?5)`)
      .bind(row.email, item, tot, row.id, Date.now()).run();
  }
  return items;
}
export async function neemToegangWeg(d, inschrijvingId) {
  await d.prepare(`DELETE FROM toegang WHERE inschrijving_id = ?`).bind(inschrijvingId).run();
}
export async function heeftToegang(d, email, item) {
  const r = await d.prepare(`SELECT 1 FROM toegang WHERE email = ? AND item = ? AND tot > ? LIMIT 1`).bind(email, item, Date.now()).first();
  return !!r;
}

// ---- beheerlogin ----
const ADMIN_COOKIE = "colleo_admin";
const ADMIN_MAX_AGE = 60 * 60 * 12; // 12 uur

export function adminEmail(env) {
  return String(env.ADMIN_EMAIL || "info@colleo.be").trim().toLowerCase();
}

async function hmac(secret, msg) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function same(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(String(a))), crypto.subtle.digest("SHA-256", enc.encode(String(b)))]);
  const ax = new Uint8Array(x), by = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ax.length; i++) diff |= ax[i] ^ by[i];
  return diff === 0;
}

export async function adminCookie(env) {
  const exp = Date.now() + ADMIN_MAX_AGE * 1000;
  const sig = await hmac(env.ADMIN_PASSWORD, "colleo-admin-v1:" + exp);
  return `${ADMIN_COOKIE}=${exp}.${sig}; Path=/; Max-Age=${ADMIN_MAX_AGE}; HttpOnly; Secure; SameSite=Strict`;
}
export const clearAdminCookie = `${ADMIN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

export async function isAdmin(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const raw = request.headers.get("Cookie") || "";
  let val = null;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === ADMIN_COOKIE) val = v.join("=");
  }
  if (!val) return false;
  const [exp, sig] = val.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return same(sig, await hmac(env.ADMIN_PASSWORD, "colleo-admin-v1:" + exp));
}

// Enkel aanvragen vanaf de eigen site (bescherming tegen formulieren van andere websites).
export function sameOrigin(request) {
  const o = request.headers.get("Origin");
  if (!o) return true;
  try { return new URL(o).host === new URL(request.url).host; } catch { return false; }
}

// ---- controles ----
export const clean = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
export const digits = (v) => String(v ?? "").replace(/\D/g, "");
export const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
// Belgisch ondernemingsnummer: 10 cijfers, begint met 0 of 1, modulo-97-controle.
export function validKbo(v) {
  const n = digits(v);
  if (n.length !== 10 || !/^[01]/.test(n)) return false;
  return 97 - (Number(n.slice(0, 8)) % 97) === Number(n.slice(8));
}
export const fmtKbo = (v) => { const n = digits(v); return `BE ${n.slice(0, 4)}.${n.slice(4, 7)}.${n.slice(7)}`; };
export const fmtRiziv = (v) => { const n = digits(v); return `${n[0]}-${n.slice(1, 6)}-${n.slice(6, 8)}-${n.slice(8)}`; };

// ---- cursistenlogin (zonder wachtwoord: inloglink per e-mail) ----
const USER_COOKIE = "colleo_user";
const USER_MAX_AGE = 60 * 60 * 24 * 30; // 30 dagen
const b64u = (str) => btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (str) => decodeURIComponent(escape(atob(str.replace(/-/g, "+").replace(/_/g, "/"))));
const userSecret = (env) => env.ADMIN_PASSWORD ? "user:" + env.ADMIN_PASSWORD : null;

export async function userCookie(env, email) {
  const exp = Date.now() + USER_MAX_AGE * 1000;
  const e = b64u(email);
  const sig = await hmac(userSecret(env), `colleo-user-v1:${e}:${exp}`);
  return `${USER_COOKIE}=${e}.${exp}.${sig}; Path=/; Max-Age=${USER_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}
export const clearUserCookie = `${USER_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export async function currentUser(request, env) {
  if (!userSecret(env)) return null;
  const raw = request.headers.get("Cookie") || "";
  let val = null;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === USER_COOKIE) val = v.join("=");
  }
  if (!val) return null;
  const [e, exp, sig] = val.split(".");
  if (!e || !exp || !sig || Number(exp) < Date.now()) return null;
  if (!(await same(sig, await hmac(userSecret(env), `colleo-user-v1:${e}:${exp}`)))) return null;
  try { return unb64u(e); } catch { return null; }
}

async function sha256hex(str) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Maakt een eenmalige inloglink (geldig 7 dagen voor welkomstmails, anders 30 minuten).
export async function maakInloglink(d, request, email, geldigMinuten = 30, wachtwoordKiezen = false) {
  const t = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await d.prepare(`INSERT INTO login_token (hash, email, exp) VALUES (?1, ?2, ?3)`).bind(await sha256hex(t), email, Date.now() + geldigMinuten * 60000).run();
  await d.prepare(`DELETE FROM login_token WHERE exp < ?`).bind(Date.now() - 86400000).run();
  return `${new URL(request.url).origin}/api/auth?t=${t}${wachtwoordKiezen ? "&n=w" : ""}`;
}
export async function gebruikInloglink(d, t) {
  if (!/^[0-9a-f]{48}$/.test(t || "")) return null;
  const hash = await sha256hex(t);
  const row = await d.prepare(`SELECT * FROM login_token WHERE hash = ?`).bind(hash).first();
  if (!row || row.gebruikt || row.exp < Date.now()) return null;
  await d.prepare(`UPDATE login_token SET gebruikt = ? WHERE hash = ?`).bind(Date.now(), hash).run();
  return row.email;
}

// ---- webinarlinks (Teams) per live opleiding, in te vullen via het beheer ----
export async function webinarLinks(d) {
  const { results } = await d.prepare(`SELECT sessie, url FROM webinar_link`).all();
  return Object.fromEntries((results || []).map((r) => [r.sessie, r.url]));
}
// Enkel https-links naar Teams (of een andere https-link als je ooit van platform wisselt).
export const geldigeLink = (u) => { try { const x = new URL(String(u).trim()); return x.protocol === "https:" ? x.toString() : null; } catch { return null; } };
// Welke webinarlinks een cursist mag zien: jaartraject → alle live opleidingen; losse opleiding → enkel die, als ze online volgt.
export function linksVoorCursist(links, ins) {
  const uit = {};
  for (const r of ins || []) {
    if (r.status !== "betaald") continue;
    if (r.opleiding === "jaartraject") { Object.assign(uit, links); continue; }
    const nr = OPLEIDINGEN[r.opleiding]?.sessie;
    let k = {}; try { k = JSON.parse(r.keuze || "{}"); } catch {}
    if (nr && links[nr] && (k.sessies || {})[nr] === "online") uit[nr] = links[nr];
  }
  return uit;
}

// ---- gegevens van een ingelogde cursist (voor portaal en e-learnings) ----
// Voortgang wordt per account op de server bewaard (tabel gebruiker_data), niet enkel in de browser.
export const DATA_SLEUTEL = (k) => k === "colleo_progress_v1" || k === "colleo_auth_v1" || /^colleo_mod3_[a-z0-9_-]{1,40}$/i.test(k);

export async function cursistInfo(d, email) {
  const { results: ins } = await d.prepare(`SELECT id, ts, opleiding, voornaam, achternaam, riziv, status, keuze FROM inschrijving WHERE email = ? AND status != 'geannuleerd' ORDER BY ts DESC`).bind(email).all();
  const { results: toe } = await d.prepare(`SELECT item, MAX(tot) AS tot FROM toegang WHERE email = ? AND tot > ? GROUP BY item`).bind(email, Date.now()).all();
  const { results: dat } = await d.prepare(`SELECT sleutel, waarde FROM gebruiker_data WHERE email = ?`).bind(email).all();
  const laatste = (ins || [])[0] || {};
  const jaar = (ins || []).find((r) => r.opleiding === "jaartraject" && r.status === "betaald");
  let keuze = null; try { keuze = jaar ? JSON.parse(jaar.keuze || "null") : null; } catch {}
  // los gekochte live opleidingen (betaald): eigen infopagina in het portaal
  const opleidingen = [];
  for (const r of ins || []) {
    const nr = OPLEIDINGEN[r.opleiding]?.sessie;
    if (!nr || r.status !== "betaald") continue;
    let k = {}; try { k = JSON.parse(r.keuze || "{}"); } catch {}
    opleidingen.push({ nr, ...SESSIES[nr], vorm: (k.sessies || {})[nr] || null });
  }
  const webinars = linksVoorCursist(await webinarLinks(d), ins);
  opleidingen.forEach((o) => { if (webinars[o.nr]) o.webinar = webinars[o.nr]; });
  return {
    email,
    naam: [laatste.voornaam, laatste.achternaam].filter(Boolean).join(" "),
    riziv: laatste.riziv || "",
    jaartraject: !!jaar,
    keuze,
    opleidingen,
    webinars,
    toegang: (toe || []).map((t) => ({ item: t.item, tot: t.tot, ...ELEARNINGS[t.item] })),
    aankopen: (ins || []).map((r) => ({ opleiding: r.opleiding, naam: OPLEIDINGEN[r.opleiding]?.naam || r.opleiding, status: r.status })),
    data: Object.fromEntries((dat || []).map((r) => [r.sleutel, r.waarde])),
    wachtwoord: await heeftWachtwoord(d, email),
  };
}

// ---- wachtwoorden van cursisten (PBKDF2-SHA256, met zout; nooit leesbaar opgeslagen) ----
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function pbkdf2(pw, saltHex, iter) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
export const WACHTWOORD_MIN = 8;
export async function zetWachtwoord(d, email, pw) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16))), iter = 100000;
  await d.prepare(`INSERT INTO wachtwoord (email, hash, salt, iter, ts) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, salt = excluded.salt, iter = excluded.iter, ts = excluded.ts`)
    .bind(email, await pbkdf2(pw, salt, iter), salt, iter, Date.now()).run();
}
export async function checkWachtwoord(d, email, pw) {
  const r = await d.prepare(`SELECT hash, salt, iter FROM wachtwoord WHERE email = ?`).bind(email).first();
  if (!r) return null; // nog geen wachtwoord
  return same(await pbkdf2(pw, r.salt, r.iter), r.hash);
}
export async function heeftWachtwoord(d, email) {
  return !!(await d.prepare(`SELECT 1 FROM wachtwoord WHERE email = ?`).bind(email).first());
}
