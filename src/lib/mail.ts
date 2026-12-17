import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { istToUtc } from "./events";

// Email is sent from the chapter's Gmail account over SMTP, using an App Password
// (Google Account → Security → 2-Step Verification → App passwords). See .env.example.
// A normal Gmail account can send about 500 emails a day.

const gmailUser = process.env.GMAIL_USER ?? "";
const gmailAppPassword = (process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s/g, "");
const fromName = process.env.MAIL_FROM_NAME || "XIE-CSI";

export const isMailConfigured = Boolean(gmailUser && gmailAppPassword);

let transporter: Transporter | null = null;
function getTransporter() {
  transporter ??= nodemailer.createTransport({
    service: "gmail",
    auth: { user: gmailUser, pass: gmailAppPassword },
  });
  return transporter;
}

export type RegistrationEmail = {
  to: string;
  fullName: string;
  details: { label: string; value: string }[];
  event: {
    slug: string;
    title: string;
    startsOn: string; // YYYY-MM-DD
    endsOn: string; // YYYY-MM-DD
    sessionCount: number;
    dailyStart: string | null; // HH:MM[:SS]
    dailyEnd: string | null;
    venue: string | null;
  };
};

// Sends the "you're registered" email, like the copy of responses a Google Form
// sends, with a calendar invite attached when the event has set times.
export async function sendRegistrationEmail({ to, fullName, details, event }: RegistrationEmail) {
  const when = formatWhen(event);
  const where = event.venue ? `${event.venue}, Xavier Institute of Engineering, Mumbai` : "Xavier Institute of Engineering, Mumbai";
  const firstName = fullName.split(/\s+/)[0];

  const text = [
    `Hi ${firstName},`,
    "",
    `You're registered for ${event.title}.`,
    "",
    `When: ${when}`,
    `Where: ${where}`,
    "",
    "Your details:",
    ...details.map((d) => `  ${d.label}: ${d.value}`),
    "",
    "Attend every session you can: certificates go to registered participants whose attendance is marked.",
    "If any detail is wrong, reply to this email.",
    "",
    "See you there,",
    "XIE-CSI",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f4f1ea;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#141311">
  <div style="max-width:560px;margin:0 auto;background:#fffdf8;border:1px solid #141311;padding:28px">
    <p style="margin:0 0 4px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#5c5850">XIE-CSI · Registration confirmed</p>
    <h1 style="margin:0 0 16px;font-size:26px;line-height:1.15">${esc(event.title)}</h1>
    <p style="margin:0 0 20px;font-size:16px;line-height:1.5">Hi ${esc(firstName)}, you're registered.</p>
    <table role="presentation" style="border-collapse:collapse;width:100%;font-size:15px;line-height:1.45;margin-bottom:20px">
      <tr><td style="padding:6px 12px 6px 0;color:#5c5850;vertical-align:top;width:96px">When</td><td style="padding:6px 0;font-weight:600">${esc(when)}</td></tr>
      <tr><td style="padding:6px 12px 6px 0;color:#5c5850;vertical-align:top">Where</td><td style="padding:6px 0;font-weight:600">${esc(where)}</td></tr>
    </table>
    <h2 style="margin:0 0 8px;font-size:15px">Your details</h2>
    <table role="presentation" style="border-collapse:collapse;width:100%;font-size:14px;line-height:1.45;border-top:1px solid #d9d4c8">
      ${details
        .map(
          (d) =>
            `<tr><td style="padding:6px 12px 6px 0;color:#5c5850;vertical-align:top;width:40%;border-bottom:1px solid #d9d4c8">${esc(d.label)}</td><td style="padding:6px 0;border-bottom:1px solid #d9d4c8">${esc(d.value)}</td></tr>`,
        )
        .join("")}
    </table>
    <p style="margin:20px 0 0;font-size:14px;line-height:1.5;color:#5c5850">Attend every session you can: certificates go to registered participants whose attendance is marked. If any detail is wrong, reply to this email.</p>
  </div>
</body></html>`;

  const ics = buildIcs(event, where);

  await getTransporter().sendMail({
    from: { name: fromName, address: gmailUser },
    to,
    replyTo: gmailUser,
    subject: `Registration confirmed: ${event.title}`,
    text,
    html,
    ...(ics ? { icalEvent: { filename: `${event.slug}.ics`, method: "PUBLISH", content: ics } } : {}),
  });
}

/** How long a sign-in code works. Enforced by login_code_status() in the database. */
export const LOGIN_CODE_MINUTES = 10;

// Sends a member their sign-in code, like the codes Telegram or Swiggy email: the code
// leads the subject so it shows in the notification, and the email has no link to click.
export async function sendLoginCode({ to, code }: { to: string; code: string }) {
  // "1234 5678" reads and copies more easily than "12345678"; works for any even length.
  const spaced = code.length % 2 === 0 ? `${code.slice(0, code.length / 2)} ${code.slice(code.length / 2)}` : code;
  const sentAt = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

  const text = [
    `Your XIE-CSI sign-in code is ${code}`,
    "",
    `Enter it on the member login page. It expires in ${LOGIN_CODE_MINUTES} minutes and works once.`,
    "",
    "If you didn't try to sign in, ignore this email: nobody can sign in without the code.",
    "Never share this code. The XIE-CSI committee will never ask you for it.",
    "",
    `Requested ${sentAt} IST`,
    "XIE-CSI",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f4f1ea;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#141311">
  <div style="display:none;max-height:0;overflow:hidden">Your sign-in code is ${esc(code)}. It expires in ${LOGIN_CODE_MINUTES} minutes.</div>
  <div style="max-width:480px;margin:0 auto;background:#fffdf8;border:1px solid #141311;padding:28px">
    <p style="margin:0 0 4px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#5c5850">XIE-CSI · Member login</p>
    <h1 style="margin:0 0 20px;font-size:24px;line-height:1.2">Your sign-in code</h1>
    <p style="margin:0 0 20px;font-size:40px;line-height:1;font-weight:700;letter-spacing:.12em;font-variant-numeric:tabular-nums;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">${esc(spaced)}</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5">Enter it on the member login page. It expires in ${LOGIN_CODE_MINUTES} minutes and works once.</p>
    <p style="margin:0;padding-top:16px;border-top:1px solid #d9d4c8;font-size:13px;line-height:1.5;color:#5c5850">If you didn’t try to sign in, ignore this email: nobody can sign in without the code. Never share it. The committee will never ask you for it.<br>Requested ${esc(sentAt)} IST.</p>
  </div>
</body></html>`;

  await getTransporter().sendMail({
    from: { name: fromName, address: gmailUser },
    to,
    subject: `${code} is your XIE-CSI sign-in code`,
    text,
    html,
    headers: {
      // A fresh id per email stops Gmail from threading codes, so the newest is on top.
      "X-Entity-Ref-ID": crypto.randomUUID(),
      "Auto-Submitted": "auto-generated",
    },
  });
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const hhmm = (t: string) => t.slice(0, 5);

function formatTime(t: string) {
  const [h, m] = hhmm(t).split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

function formatWhen(e: RegistrationEmail["event"]) {
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
  const dates =
    e.startsOn === e.endsOn
      ? fmt(e.startsOn, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      : `${fmt(e.startsOn, { day: "numeric", month: "long" })} – ${fmt(e.endsOn, { day: "numeric", month: "long", year: "numeric" })}`;
  const times = e.dailyStart && e.dailyEnd ? `, ${formatTime(e.dailyStart)} – ${formatTime(e.dailyEnd)}` : "";
  const daily = e.sessionCount > 1 && times ? " daily" : "";
  return `${dates}${times}${daily} (IST)`;
}

// UTC timestamps (…Z) need no VTIMEZONE block, so every calendar shows the right IST time.
const icsUtc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

function buildIcs(e: RegistrationEmail["event"], where: string) {
  if (!e.dailyStart || !e.dailyEnd) return null;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//XIE-CSI//Registrations//EN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.slug}@xie-csi`,
    `DTSTAMP:${icsUtc(new Date())}`,
    `DTSTART:${icsUtc(istToUtc(e.startsOn, hhmm(e.dailyStart)))}`,
    `DTEND:${icsUtc(istToUtc(e.startsOn, hhmm(e.dailyEnd)))}`,
    ...(e.sessionCount > 1 ? [`RRULE:FREQ=DAILY;COUNT=${e.sessionCount}`] : []),
    `SUMMARY:${icsText(`${e.title} (XIE-CSI)`)}`,
    `LOCATION:${icsText(where)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}
