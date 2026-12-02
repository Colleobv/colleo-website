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

export async function stuurMail(env, { to, subject, text, html }) {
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
  const body = [
    `From: ${hdr("Colleo")} <${from}>`,
    `To: <${to}>`,
    `Reply-To: <${env.SMTP_USER}>`,
    `Subject: ${hdr(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${from.split("@")[1] || "colleo.be"}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${grens}"`,
    "",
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
    "",
  ].join("\r\n");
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

// Mail met inloglink (na betaling of bij aanvraag via colleo.be/login).
export function inlogMail({ voornaam, link, welkom, items, wachtwoord }) {
  wachtwoord = wachtwoord || welkom;
  const aanhef = voornaam ? `Dag ${voornaam},` : "Dag,";
  const intro = welkom
    ? "Bedankt voor je betaling. Je toegang tot Colleo staat klaar."
    : wachtwoord ? "Je vroeg een link aan om je wachtwoord voor Colleo te kiezen." : "Je vroeg een inloglink aan voor Colleo.";
  const actie = wachtwoord ? "Klik op deze link om je wachtwoord te kiezen" : "Klik op deze link om in te loggen";
  const knop = wachtwoord ? "Kies je wachtwoord" : "Inloggen bij Colleo";
  const later = "Daarna log je in via colleo.be/login met je e-mailadres en wachtwoord.";
  const lijst = items && items.length ? `\n\nJe hebt toegang tot:\n${items.map((x) => "- " + x).join("\n")}` : "";
  const geldig = welkom ? "Deze link is 7 dagen geldig en werkt één keer." : "Deze link is 30 minuten geldig en werkt één keer.";
  const text = `${aanhef}\n\n${intro}${lijst}\n\n${actie}:\n${link}\n\n${geldig} ${later}\n\nVragen? Antwoord gewoon op deze mail.\n\nHet Colleo-team\ncolleo.be`;
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1b2436;max-width:520px">
<p>${esc(aanhef)}</p><p>${esc(intro)}</p>
${items && items.length ? `<p>Je hebt toegang tot:</p><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
<p style="margin:26px 0"><a href="${esc(link)}" style="background:#1e2d4a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">${esc(knop)}</a></p>
<p style="color:#5b6577;font-size:13px">${esc(geldig)} Daarna log je in via <a href="https://colleo.be/login" style="color:#0f5e50">colleo.be/login</a> met je e-mailadres en wachtwoord.</p>
<p>Vragen? Antwoord gewoon op deze mail.</p>
<p style="color:#0f5e50;font-weight:600">Het Colleo-team</p></div>`;
  return { subject: welkom ? "Je toegang tot Colleo" : wachtwoord ? "Kies je wachtwoord voor Colleo" : "Je inloglink voor Colleo", text, html };
}
