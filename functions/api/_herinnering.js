// Herinneringsmail een week voor elke opleiding: fysiek (locatie, timetable) of online (Teams via het portaal).
// Wordt elke ochtend automatisch opgeroepen (GitHub Actions, .github/workflows/herinneringen.yml).
// Veilig om vaker op te roepen: elke deelnemer krijgt per opleiding maar één mail (tabel "herinnering").
// Wie zich later inschrijft (minder dan een week vooraf), krijgt de mail bij de eerstvolgende ronde.
import { appDb, SESSIES, LOCATIE, OPLEIDINGEN } from "./_app.js";
import { stuurMail, herinneringMail, herinneringOnlineMail, mailKlaar } from "./_mail.js";

const DAGEN_VOORAF = 7;
const vandaag = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date()); // JJJJ-MM-DD
const verschil = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const lang = (dag) => new Intl.DateTimeFormat("nl-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(dag + "T12:00:00Z"));

export async function verstuurHerinneringen(env, { alleenTonen = false } = {}) {
  const d = await appDb(env);
  if (!d) return { error: "no_db" };
  const nu = vandaag();
  const sessies = Object.entries(SESSIES).filter(([, s]) => s.dag && (() => { const n = verschil(nu, s.dag); return n >= 1 && n <= DAGEN_VOORAF; })());
  const verslag = { vandaag: nu, sessies: sessies.map(([nr]) => nr), verstuurd: 0, mislukt: 0, mail: mailKlaar(env) };
  if (!sessies.length) return verslag;
  const { results } = await d.prepare(`SELECT id, opleiding, voornaam, email, keuze FROM inschrijving WHERE status = 'betaald'`).all();
  for (const [nr, s] of sessies) {
    for (const r of results || []) {
      let k = {}; try { k = JSON.parse(r.keuze || "{}"); } catch {}
      const vorm = (k.sessies || {})[nr];
      const hoort = r.opleiding === "jaartraject" || OPLEIDINGEN[r.opleiding]?.sessie === nr;
      if (!hoort || (vorm !== "fysiek" && vorm !== "online")) continue;
      const online = vorm === "online" || s.enkelOnline;
      const al = await d.prepare(`SELECT 1 FROM herinnering WHERE inschrijving_id = ? AND sessie = ?`).bind(r.id, nr).first();
      if (al || alleenTonen || !mailKlaar(env)) continue;
      let m = { ok: false };
      try { m = await stuurMail(env, { to: r.email, ...(online ? herinneringOnlineMail({ voornaam: r.voornaam, naam: s.naam, datum: lang(s.dag) }) : herinneringMail({ voornaam: r.voornaam, naam: s.naam, datum: lang(s.dag), locatie: LOCATIE })) }); } catch {}
      if (m.ok) {
        await d.prepare(`INSERT OR IGNORE INTO herinnering (inschrijving_id, sessie, email, ts) VALUES (?1, ?2, ?3, ?4)`).bind(r.id, nr, r.email, Date.now()).run();
        verslag.verstuurd++;
      } else verslag.mislukt++;
    }
  }
  return verslag;
}

// Voorbeeld voor het beheer: zelfde mail, naar een opgegeven adres (zie beheer.js, actie "testherinnering").
export function voorbeeldHerinnering(nr = "1", online = false) {
  const s = SESSIES[nr] || SESSIES[1];
  return online ? herinneringOnlineMail({ voornaam: "Koen", naam: s.naam, datum: lang(s.dag) }) : herinneringMail({ voornaam: "Koen", naam: s.naam, datum: lang(s.dag), locatie: LOCATIE });
}
