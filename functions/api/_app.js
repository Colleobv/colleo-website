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
];

let ready = false;
export async function appDb(env) {
  const d = env.STATS_DB;
  if (!d) return null;
  if (!ready) {
    await d.batch(SCHEMA.map((s) => d.prepare(s)));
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

// Opleidingen die je kan boeken. Prijzen in euro; de server bepaalt het bedrag, niet de browser.
export const OPLEIDINGEN = {
  jaartraject: { naam: "Jaartraject (5 avondsessies + 2 peer reviews)", prijs: 810 },
};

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
