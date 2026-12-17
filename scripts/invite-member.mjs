// Adds an invited member: creates their Supabase Auth account (if needed) and an active
// row in public.members. The email is passed on the command line, never stored in code.
//
//   node --env-file=.env.local scripts/invite-member.mjs <email> --title="Graphics Head" [--name="Omkar Mohite"]
//
// The title is the committee role as printed on the roster (src/content/team.ts); it
// decides the member's team and access level (see supabase/migrations/20261214080327_portal.sql).
// Run it again with a new title to change someone's role.
//
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.
// No email is sent here: the member signs in at /login, which emails them a code.

import { createClient } from "@supabase/supabase-js";

// title (lowercase) -> [team, access]
const ROLES = {
  // Admins: everything, and approve files.
  president: ["core", "admin"],
  "joint president": ["core", "admin"],
  "vice president": ["core", "admin"],
  convener: ["core", "admin"],
  "co-ordinator": ["core", "admin"],
  // Overseers: view everything.
  secretary: ["core", "overseer"],
  "joint secretary": ["core", "overseer"],
  "general advisor": ["core", "overseer"],
  "secretary advisor": ["core", "overseer"],
  // Treasurers: view everything, the only ones who write finance.
  treasurer: ["treasury", "treasurer"],
  "student treasurer": ["treasury", "treasurer"],
  "joint student treasurer": ["treasury", "treasurer"],
  // Advisors: view their own team's work only.
  "treasury advisor": ["treasury", "advisor"],
  "technical advisor": ["technical", "advisor"],
  "publicity advisor": ["publicity", "advisor"],
  "event management advisor": ["event_management", "advisor"],
  "documentation advisor": ["documentation", "advisor"],
  "graphics advisor": ["graphics", "advisor"],
  "member advisor": ["members", "advisor"],
  // Teams.
  "technical head": ["technical", "head"],
  "asst. technical head": ["technical", "head"],
  "technical member": ["technical", "member"],
  "event manager": ["event_management", "head"],
  "event manager member": ["event_management", "member"],
  "documentation head": ["documentation", "head"],
  "asst. documentation head": ["documentation", "head"],
  "documentation member": ["documentation", "member"],
  "publicity head": ["publicity", "head"],
  "asst. publicity head": ["publicity", "head"],
  "publicity member": ["publicity", "member"],
  "graphics head": ["graphics", "head"],
  "asst. graphics head": ["graphics", "head"],
  "graphics member": ["graphics", "member"],
  member: ["members", "member"],
};

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).trim();

const email = process.argv[2]?.trim().toLowerCase();
const title = arg("title");
const fullName = arg("name") || null;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const usage = 'Usage: node --env-file=.env.local scripts/invite-member.mjs <email> --title="Graphics Head" [--name="Full Name"]';
if (!email || !title) {
  console.error(usage);
  process.exit(1);
}
// Same rule as src/lib/auth/college-email.ts and the members_college_email constraint.
if (!/^[a-z0-9._%+-]+@([a-z0-9-]+\.)*xavier\.ac\.in$/.test(email)) {
  console.error(`Members sign in with a college address ending in xavier.ac.in (e.g. name@student.xavier.ac.in). Got: ${email}`);
  process.exit(1);
}
const role = ROLES[title.toLowerCase()];
if (!role) {
  console.error(`Unknown title "${title}". Known titles:\n  ${Object.keys(ROLES).join("\n  ")}`);
  process.exit(1);
}
const [team, access] = role;
if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

// Say which database this writes to, so a dev invite never lands in production unnoticed.
console.log(`Supabase project: ${new URL(url).hostname.split(".")[0]}`);

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function findUserId(address) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const match = data.users.find((u) => u.email?.toLowerCase() === address);
    if (match) return match.id;
    if (data.users.length < 200) return null;
  }
  return null;
}

let userId = await findUserId(email);
if (!userId) {
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) {
    console.error("Could not create the account:", error.message);
    process.exit(1);
  }
  userId = data.user.id;
  console.log("Created auth account.");
} else {
  console.log("Auth account already exists.");
}

const row = { user_id: userId, email, title, team, access, status: "active" };
if (fullName) row.full_name = fullName;

const { error: memberError } = await admin.from("members").upsert(row, { onConflict: "user_id" });
if (memberError) {
  console.error("Could not add the member row:", memberError.message);
  console.error("Have the migrations in supabase/migrations been applied?");
  process.exit(1);
}

console.log(`Active member added: ${title} (team: ${team}, access: ${access}). They can now sign in at /login.`);
