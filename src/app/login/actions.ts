"use server";

import { redirect } from "next/navigation";
import { codeCopy, loginCopy, loginNotices } from "@/content/portal";
import { isCollegeEmail, normaliseEmail } from "@/lib/auth/college-email";
import { findActiveMember } from "@/lib/auth/member";
import { isMailConfigured, sendLoginCode } from "@/lib/mail";
import { createSupabaseAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { isAuthConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type LoginState =
  | { step: "email"; email?: string; error?: string }
  | { step: "code"; email: string; error?: string; resent?: boolean };

// Supabase codes are 6 digits by default (configurable up to 10). Kept as text so
// leading zeroes survive.
const looksLikeCode = (v: string) => /^\d{6,10}$/.test(v);

// Every answer to "send me a code" takes at least this long, so response time doesn't
// reveal whether an address belongs to a member (members wait for the email to send).
const MIN_SEND_MS = 1200;

// The member login form posts here. `intent` picks the step:
//   send / resend → email a one-time code   verify → check the code and sign in
export async function submitLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const intent = String(formData.get("intent") ?? "send");
  const email = normaliseEmail(String(formData.get("email") ?? ""));

  if (!isCollegeEmail(email)) return { step: "email", email, error: loginCopy.invalidEmail };
  if (!isAuthConfigured || !isAdminConfigured || !isMailConfigured) {
    return { step: "email", email, error: loginCopy.notConfigured };
  }

  if (intent === "verify") return verifyCode(email, String(formData.get("token") ?? ""));
  return requestCode(email, intent === "resend");
}

// How a code is sent: the server asks Supabase Auth to make a one-time code for the
// member (admin generateLink: Supabase stores it, sends nothing) and emails it from the
// chapter's Gmail. Supabase's own mailer, with its sender name, link-style template and
// tiny hourly limit, is never involved. Only active members get a code; to avoid
// revealing who is on the list, everyone else sees the same "enter your code" step.
async function requestCode(email: string, resend: boolean): Promise<LoginState> {
  const started = Date.now();
  const result = await sendCodeToMember(email, resend);
  const wait = MIN_SEND_MS - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return result;
}

async function sendCodeToMember(email: string, resend: boolean): Promise<LoginState> {
  const fail = (error: string): LoginState => (resend ? { step: "code", email, error } : { step: "email", email, error });
  const admin = createSupabaseAdminClient();

  const { data: member, error: memberError } = await admin
    .from("members")
    .select("user_id")
    .eq("email", email)
    .eq("status", "active")
    .maybeSingle();
  if (memberError) {
    console.error("requestCode: member lookup failed", memberError.code);
    return fail(codeCopy.sendFailed);
  }
  if (!member) return { step: "code", email, resent: resend };

  const { data: waitSeconds, error: limitError } = await admin.rpc("login_code_requested", { p_email: email });
  if (limitError) {
    console.error("requestCode: rate limit check failed", limitError.code);
    return fail(codeCopy.sendFailed);
  }
  if (waitSeconds > 0) {
    // A code went out moments ago: on first send just move on to it, on resend say when.
    return resend ? { step: "code", email, error: codeCopy.waitBeforeResend(waitSeconds) } : { step: "code", email };
  }

  // A new code replaces any earlier one for this account.
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const code = link?.properties?.email_otp;
  if (linkError || !code) {
    console.error("requestCode: generateLink failed", linkError?.code, linkError?.status);
    return fail(codeCopy.sendFailed);
  }

  try {
    await sendLoginCode({ to: email, code });
  } catch (err) {
    // Never log the code itself.
    console.error("requestCode: email failed", err instanceof Error ? err.message : err);
    return fail(codeCopy.sendFailed);
  }
  return { step: "code", email, resent: resend };
}

// Checks the code, which creates the session cookies, then lets only active members in.
// A valid account without an active membership is signed straight out again, so it
// never holds a session the dashboard would bounce (no redirect loop).
async function verifyCode(email: string, rawToken: string): Promise<LoginState> {
  const token = rawToken.replace(/\D/g, "");
  if (!looksLikeCode(token)) return { step: "code", email, error: codeCopy.invalidFormat };

  // Our own limits first: codes last 10 minutes, and five wrong guesses lock the code.
  const admin = createSupabaseAdminClient();
  const { data: status, error: statusError } = await admin.rpc("login_code_status", { p_email: email });
  if (statusError) {
    console.error("verifyCode: status check failed", statusError.code);
    return { step: "code", email, error: codeCopy.verifyFailed };
  }
  if (status === "expired") return { step: "code", email, error: codeCopy.wrongOrExpired };
  if (status === "locked") return { step: "code", email, error: codeCopy.tooManyAttempts };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });

  if (error || !data.user) {
    await admin.rpc("login_code_result", { p_email: email, p_ok: false });
    if (error?.status === 429 || error?.code === "over_request_rate_limit") {
      return { step: "code", email, error: codeCopy.tooManyAttempts };
    }
    if (!error || error.code === "otp_expired" || [400, 401, 403].includes(error.status ?? 0)) {
      return { step: "code", email, error: codeCopy.wrongOrExpired };
    }
    console.error("verifyCode failed", error.code, error.status);
    return { step: "code", email, error: codeCopy.verifyFailed };
  }
  await admin.rpc("login_code_result", { p_email: email, p_ok: true });

  const member = await findActiveMember(supabase, data.user.id);
  if (!member) {
    await supabase.auth.signOut();
    return { step: "email", email, error: loginNotices["no-access"].text };
  }
  redirect("/dashboard");
}
