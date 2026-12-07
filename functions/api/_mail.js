// E-mail versturen via de eigen mailbox (SMTP met TLS, poort 465). Geen extra dienst of abonnement.
// Instellen in Cloudflare (Settings → Variables and Secrets):
//   SMTP_HOST  bv. de uitgaande server van de mailbox info@colleo.be
//   SMTP_PORT  465 (standaard)
//   SMTP_USER  info@colleo.be
//   SMTP_PASS  wachtwoord van de mailbox (type Secret)
// Zolang dit niet ingesteld is, wordt er niets verstuurd en kan het beheer de inloglink zelf kopiëren.
import { connect } from "cloudflare:sockets";

export const mailKlaar = (env) => !!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);

const b64 = (str) => btoa(unescape(encodeURIComponent(str)));
const hdr = (str) => /^[\x20-\x7e]*$/.test(str) ? str : `=?UTF-8?B?${b64(str)}?=`;

// bijlagen: [{ naam: "Factuur.pdf", type: "application/pdf", base64: "…" }]
export async function stuurMail(env, { to, subject, text, html, bijlagen = [] }) {
  if (!mailKlaar(env)) return { ok: false, reden: "geen_smtp" };
  const from = env.SMTP_FROM || env.SMTP_USER;
  const socket = connect({ hostname: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465) }, { secureTransport: "on", allowHalfOpen: false });
  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  const enc = new TextEncoder(), dec = new TextDecoder();
  let buf = "";
  async function lees() {
    // leest tot een volledige SMTP-reactie (laatste regel "NNN ")
    for (;;) {
      const lines = buf.split("\r\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) {
          const resp = lines.slice(0, i + 1).join("\n");
          buf = lines.slice(i + 1).join("\r\n");
          return { code: Number(lines[i].slice(0, 3)), resp };
        }
      }
      const { value, done } = await reader.read();
      if (done) throw new Error("SMTP-verbinding gesloten");
      buf += dec.decode(value, { stream: true });
    }
  }
  async function cmd(line, verwacht) {
    if (line !== null) await writer.write(enc.encode(line + "\r\n"));
    const r = await lees();
    if (!verwacht.includes(r.code)) throw new Error(`SMTP ${r.code}: ${r.resp.slice(0, 200)}`);
    return r;
  }
  const grens = "colleo-" + crypto.randomUUID();
  const mix = "colleo-mix-" + crypto.randomUUID();
  const bijl = (bijlagen || []).filter((b) => b && b.base64);
  const kop = [
    `From: ${hdr("Colleo")} <${from}>`,
    `To: <${to}>`,
    `Reply-To: <${env.SMTP_USER}>`,
    `Subject: ${hdr(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${from.split("@")[1] || "colleo.be"}>`,
    "MIME-Version: 1.0",
  ];
  const alt = [
    `--${grens}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(text).replace(/.{76}/g, "$&\r\n"),
    `--${grens}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(html || text).replace(/.{76}/g, "$&\r\n"),
    `--${grens}--`,
  ];
  const body = (bijl.length ? [
    ...kop,
    `Content-Type: multipart/mixed; boundary="${mix}"`,
    "",
    `--${mix}`,
    `Content-Type: multipart/alternative; boundary="${grens}"`,
    "",
    ...alt,
    ...bijl.flatMap((b) => [
      `--${mix}`,
      `Content-Type: ${b.type || "application/pdf"}; name="${hdr(b.naam)}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${hdr(b.naam)}"`,
      "",
      String(b.base64).replace(/\s+/g, "").replace(/.{76}/g, "$&\r\n"),
    ]),
    `--${mix}--`,
    "",
  ] : [...kop, `Content-Type: multipart/alternative; boundary="${grens}"`, "", ...alt, ""]).join("\r\n");
  try {
    await cmd(null, [220]);
    await cmd("EHLO colleo.be", [250]);
    await cmd("AUTH LOGIN", [334]);
    await cmd(b64(env.SMTP_USER), [334]);
    await cmd(b64(env.SMTP_PASS), [235]);
    await cmd(`MAIL FROM:<${from}>`, [250]);
    await cmd(`RCPT TO:<${to}>`, [250, 251]);
    await cmd("DATA", [354]);
    await cmd(body.replace(/\r\n\./g, "\r\n..") + "\r\n.", [250]);
    await writer.write(enc.encode("QUIT\r\n")).catch(() => {});
    return { ok: true };
  } catch (e) {
    return { ok: false, reden: String(e.message || e) };
  } finally {
    try { await socket.close(); } catch {}
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Mail met inloglink (na betaling = welkomstmail, of bij aanvraag via colleo.be/login).
export function inlogMail({ voornaam, link, welkom, items, wachtwoord, factuur }) {
  wachtwoord = wachtwoord || welkom;
  const aanhef = voornaam ? `Dag ${voornaam},` : "Dag,";
  const knop = wachtwoord ? "Kies je wachtwoord" : "Inloggen bij Colleo";
  const geldig = welkom ? "Deze link is 7 dagen geldig en werkt één keer." : "Deze link is 30 minuten geldig en werkt één keer.";
  const later = "Daarna log je in via colleo.be/login met je e-mailadres en wachtwoord.";
  const lijst = items && items.length ? items : [];

  // tekstblokken: [soort, inhoud]  soort = p | lijst | knop | klein
  const blokken = welkom ? [
    ["p", "Van harte welkom bij Colleo! Je betaling is goed ontvangen en je inschrijving is helemaal in orde."],
    ["p", "Bedankt voor je vertrouwen. Colleo is opgericht door kinesitherapeuten, voor kinesitherapeuten, en dat je voor ons kiest, betekent veel voor ons. We kijken ernaar uit om er samen met jou een boeiend en vruchtbaar opleidingsjaar van te maken."],
    ...(lijst.length ? [["p", "Je bent ingeschreven voor:"], ["lijst", lijst]] : []),
    ...(factuur ? [["p", "Je factuur vind je in bijlage. Die is al betaald, je hoeft dus niets meer te doen."]] : []),
    ["p", "In je persoonlijke portaal vind je alles op één plek: je gekozen opleidingen en e-learnings, je voortgang en wat je dit jaar nog in orde moet brengen voor Pro-Q-Kine, met handige stappenplannen. Om te starten kies je eerst een wachtwoord:"],
    ["knop", knop],
    ["klein", `${geldig} ${later}`],
    ["p", "Heb je een vraag, twijfel je over iets of loopt er iets niet zoals verwacht? Laat het ons gerust weten, hoe klein de vraag ook is. Antwoord gewoon op deze mail of schrijf naar info@colleo.be, we helpen je graag verder."],
    ["p", "Tot binnenkort!"],
  ] : [
    ["p", wachtwoord ? "Je vroeg een link aan om je wachtwoord voor Colleo te kiezen. Klik op de knop hieronder:" : "Je vroeg een inloglink aan voor Colleo. Klik op de knop hieronder:"],
    ["knop", knop],
    ["klein", `${geldig} ${later}`],
    ["p", "Heb je deze link niet zelf aangevraagd? Dan mag je deze mail gewoon negeren. Vragen? Antwoord op deze mail of schrijf naar info@colleo.be."],
  ];

  const text = [aanhef, ...blokken.map(([t, v]) =>
    t === "lijst" ? v.map((x) => "- " + x).join("\n") : t === "knop" ? `${v}:\n${link}` : v
  ), "Warme groeten,\nHet Colleo-team\ncolleo.be"].join("\n\n");

  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1b2436;max-width:560px">
<p>${esc(aanhef)}</p>
${blokken.map(([t, v]) =>
    t === "lijst" ? `<ul style="padding-left:20px;margin:0 0 14px">${v.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
    : t === "knop" ? `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#1e2d4a;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:600;display:inline-block">${esc(v)}</a></p>`
    : t === "klein" ? `<p style="color:#5b6577;font-size:13px">${esc(v)}</p>`
    : `<p>${esc(v)}</p>`).join("\n")}
<p>Warme groeten,<br><span style="color:#0f5e50;font-weight:600">Het Colleo-team</span><br><a href="https://colleo.be" style="color:#0f5e50">colleo.be</a></p></div>`;

  const subject = welkom ? "Welkom bij Colleo!" : wachtwoord ? "Kies je wachtwoord voor Colleo" : "Je inloglink voor Colleo";
  return { subject, text, html };
}

// Bevestiging bij betalen met overschrijving: rekeningnummer, bedrag en gestructureerde mededeling.
export function overschrijvingMail({ voornaam, naam, bedrag, iban, mededeling, dagen, factuur }) {
  const aanhef = voornaam ? `Dag ${voornaam},` : "Dag,";
  const rijen = [["Bedrag", bedrag], ["Rekeningnummer", iban], ["Op naam van", "Colleo BV"], ["Mededeling", mededeling]];
  const p = [
    `Bedankt voor je inschrijving bij Colleo voor: ${naam}.`,
    `Je koos om te betalen met een overschrijving. Wil je het bedrag binnen ${dagen} dagen overschrijven met deze gegevens? Gebruik zeker de gestructureerde mededeling, dan herkennen we je betaling automatisch.`,
  ];
  const na = "Zodra je betaling binnen is, krijg je een e-mail om je wachtwoord te kiezen en in te loggen op je portaal. " + (factuur ? "Je factuur vind je in bijlage." : "Je factuur ontvang je apart.");
  const vraag = "Vragen? Antwoord gewoon op deze mail of schrijf naar info@colleo.be.";
  const text = [aanhef, ...p, rijen.map(([k, v]) => `${k}: ${v}`).join("\n"), na, vraag, "Warme groeten,\nHet Colleo-team\ncolleo.be"].join("\n\n");
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1b2436;max-width:560px">
<p>${esc(aanhef)}</p>${p.map((x) => `<p>${esc(x)}</p>`).join("")}
<table style="border-collapse:collapse;margin:8px 0 18px;background:#f7f3ec;border-radius:12px">${rijen.map(([k, v]) => `<tr><td style="padding:8px 14px;color:#5b6577">${esc(k)}</td><td style="padding:8px 14px;font-weight:600">${esc(v)}</td></tr>`).join("")}</table>
<p>${esc(na)}</p><p>${esc(vraag)}</p>
<p>Warme groeten,<br><span style="color:#0f5e50;font-weight:600">Het Colleo-team</span><br><a href="https://colleo.be" style="color:#0f5e50">colleo.be</a></p></div>`;
  return { subject: "Je inschrijving bij Colleo: betaalgegevens", text, html };
}

// Herinnering een week voor een fysieke opleiding: locatie, timetable en praktische afspraken.
export function herinneringMail({ voornaam, naam, datum, locatie }) {
  const aanhef = voornaam ? `Dag ${voornaam},` : "Dag,";
  const intro = `Over een week is het zover: op ${datum} volg je "${naam}" bij Colleo, fysiek in ${locatie.naam}. We kijken ernaar uit je te zien!`;
  const tijden = [["18u30", "Ontvangst"], ["19u00", "Stipt begin van de opleiding"], ["22u00", "Einde"]];
  const blokken = [
    ["Waar?", `${locatie.naam}, ${locatie.adres}`],
    ["Bij aankomst", `Meld je aan aan het onthaal van ${locatie.naam} en vraag de weg naar de opleiding van Colleo.`],
    ["Voorbereiding", "Lees vooraf de twee artikels die je van ons kreeg; je vindt ze ook in je portaal. Draag comfortabele kledij, want we oefenen ook praktisch."],
    ["Kan je toch niet komen?", "Laat het ons zo snel mogelijk weten via info@colleo.be, dan geven we je plaats aan een collega. Je kan die avond ook live online meevolgen."],
  ];
  const text = [aanhef, intro, "Timetable:\n" + tijden.map(([u, t]) => `${u}  ${t}`).join("\n"),
    ...blokken.map(([k, v]) => `${k}\n${v}`), `Routebeschrijving: ${locatie.kaart}`, "Tot volgende week!", "Warme groeten,\nHet Colleo-team\ncolleo.be"].join("\n\n");
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1b2436;max-width:560px">
<p>${esc(aanhef)}</p><p>${esc(intro)}</p>
<p style="margin:18px 0 6px;font-weight:600;color:#1e2d4a">Timetable</p>
<table style="border-collapse:collapse;background:#f7f3ec;border-radius:12px;margin-bottom:14px">${tijden.map(([u, t]) => `<tr><td style="padding:7px 14px;font-weight:700;color:#0f5e50">${u}</td><td style="padding:7px 14px">${esc(t)}</td></tr>`).join("")}</table>
${blokken.map(([k, v]) => `<p><b>${esc(k)}</b><br>${esc(v)}</p>`).join("")}
<p style="margin:22px 0"><a href="${esc(locatie.kaart)}" style="background:#1e2d4a;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:600;display:inline-block">Routebeschrijving</a></p>
<p>Tot volgende week!</p>
<p>Warme groeten,<br><span style="color:#0f5e50;font-weight:600">Het Colleo-team</span><br><a href="https://colleo.be" style="color:#0f5e50">colleo.be</a></p></div>`;
  return { subject: `Volgende week: ${naam} – praktische info`, text, html };
}

// Herinnering een week voor een opleiding die de deelnemer online (Teams) volgt.
export function herinneringOnlineMail({ voornaam, naam, datum }) {
  const aanhef = voornaam ? `Dag ${voornaam},` : "Dag,";
  const intro = `Over een week is het zover: op ${datum} volg je "${naam}" bij Colleo, live online via Microsoft Teams.`;
  const tijden = [["18u45", "De webinar staat open, test gerust je camera en micro"], ["19u00", "Stipt begin van de opleiding"], ["22u00", "Einde"]];
  const blokken = [
    ["Deelnemen", "Log in op je portaal via colleo.be/login. Bij de opleiding staat de knop “Deelnemen aan de webinar (Teams)”. Je kan Teams in je browser gebruiken; een app installeren hoeft niet."],
    ["Voorbereiding", "Lees vooraf de twee artikels die je van ons kreeg; je vindt ze ook in je portaal. Zorg voor een rustige plek en een stabiele internetverbinding, zodat je ook kan meedoen aan de casuïstiek."],
    ["Vragen?", "Mail ons via info@colleo.be."],
  ];
  const link = "https://colleo.be/login";
  const text = [aanhef, intro, "Timetable:\n" + tijden.map(([u, t]) => `${u}  ${t}`).join("\n"), ...blokken.map(([k, v]) => `${k}\n${v}`), `Naar je portaal: ${link}`, "Tot volgende week!", "Warme groeten,\nHet Colleo-team\ncolleo.be"].join("\n\n");
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1b2436;max-width:560px">
<p>${esc(aanhef)}</p><p>${esc(intro)}</p>
<p style="margin:18px 0 6px;font-weight:600;color:#1e2d4a">Timetable</p>
<table style="border-collapse:collapse;background:#f7f3ec;border-radius:12px;margin-bottom:14px">${tijden.map(([u, t]) => `<tr><td style="padding:7px 14px;font-weight:700;color:#0f5e50">${u}</td><td style="padding:7px 14px">${esc(t)}</td></tr>`).join("")}</table>
${blokken.map(([k, v]) => `<p><b>${esc(k)}</b><br>${esc(v)}</p>`).join("")}
<p style="margin:22px 0"><a href="${link}" style="background:#1e2d4a;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:600;display:inline-block">Naar je portaal</a></p>
<p>Tot volgende week!</p>
<p>Warme groeten,<br><span style="color:#0f5e50;font-weight:600">Het Colleo-team</span><br><a href="https://colleo.be" style="color:#0f5e50">colleo.be</a></p></div>`;
  return { subject: `Volgende week online: ${naam} – zo neem je deel`, text, html };
}
