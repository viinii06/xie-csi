"use client";

import { useActionState, useEffect, useRef } from "react";
import { registerForEvent, type FieldName, type RegistrationState } from "@/app/register/[slug]/actions";
import { registrationCopy as copy } from "@/content/registration";
import { ArrowRight } from "../icons";

export type ExtraQuestion = { id: string; label: string; required?: boolean };

const initial: RegistrationState = { status: "idle" };

// Public registration form, like a Google Form but on the site. All checks that
// matter (open, capacity, duplicates) happen on the server; the browser only
// keeps people from sending an obviously incomplete form.
export function RegistrationForm({ slug, questions }: { slug: string; questions: ExtraQuestion[] }) {
  const [state, formAction, pending] = useActionState(registerForEvent.bind(null, slug), initial);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state.status === "registered" || state.status === "already") doneRef.current?.focus();
    if (state.status === "error") alertRef.current?.focus();
  }, [state]);

  if (state.status === "registered" || state.status === "already") {
    const msg = state.status === "already" ? copy.done.already(state.email) : copy.done.emailSent(state.email);
    return (
      <section aria-labelledby="done-title" className="mt-7 border border-ink bg-paper p-5 md:mt-8 md:p-7">
        <h2 ref={doneRef} id="done-title" tabIndex={-1} className="text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] outline-none">
          {state.status === "already" ? copy.done.alreadyTitle : copy.done.title}
        </h2>
        <p className="mt-2 leading-snug">
          {state.status === "registered" && !state.emailSent ? (
            copy.done.emailFailed
          ) : (
            <>
              {msg.before}
              <span className="break-all font-semibold">{msg.email}</span>
              {msg.after}
            </>
          )}
        </p>
      </section>
    );
  }

  const error = state.status === "error" ? state : null;
  const values = error?.values ?? {};
  const fieldError = (name: FieldName) => error?.fields?.[name];

  return (
    <form
      // Remount after each failed attempt so fields show the values just sent.
      key={error ? JSON.stringify(error.values) : "fresh"}
      action={formAction}
      onSubmit={(e) => {
        if (pending) e.preventDefault();
      }}
      aria-busy={pending}
      className="mt-7 border border-ink bg-paper p-5 md:mt-8 md:p-7"
    >
      {error && (
        <p ref={alertRef} tabIndex={-1} role="alert" className="field-error mb-5 border-b border-rule pb-4 font-semibold leading-snug outline-none">
          {error.message}
        </p>
      )}

      <div className="grid gap-5">
        <Field name="full_name" label="Full name" autoComplete="name" defaultValue={values.full_name} error={fieldError("full_name")} />
        <Field
          name="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          defaultValue={values.email}
          error={fieldError("email")}
          hint="Your confirmation and certificate go here."
        />
        <Field name="phone" label="Phone (WhatsApp)" type="tel" inputMode="tel" autoComplete="tel" defaultValue={values.phone} error={fieldError("phone")} />
        <Field
          name="college"
          label="College"
          autoComplete="organization"
          defaultValue={values.college ?? "Xavier Institute of Engineering"}
          error={fieldError("college")}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field name="department" label="Department" defaultValue={values.department} error={fieldError("department")} placeholder="e.g. Computer" />
          <div>
            <label htmlFor="year_of_study" className="block text-[0.9375rem] font-semibold">
              Year
            </label>
            <select
              id="year_of_study"
              name="year_of_study"
              required
              defaultValue={values.year_of_study ?? ""}
              aria-invalid={Boolean(fieldError("year_of_study"))}
              aria-describedby={fieldError("year_of_study") ? "year_of_study-error" : undefined}
              className="field-box mt-2 block h-14 w-full border bg-paper px-4 text-lg"
            >
              <option value="" disabled>
                Choose…
              </option>
              {copy.yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            {fieldError("year_of_study") && <FieldError id="year_of_study-error" message={fieldError("year_of_study")!} />}
          </div>
        </div>
        <Field name="roll_no" label="Roll no." optional defaultValue={values.roll_no} />

        {questions.map((q) => (
          <Field key={q.id} name={`q_${q.id}`} label={q.label} optional={!q.required} defaultValue={values[`q_${q.id}`]} />
        ))}

        <label className="flex min-h-11 items-center gap-3 text-[0.9375rem]">
          <input type="checkbox" name="is_csi_member" defaultChecked={values.is_csi_member === "on"} className="size-5 accent-[var(--color-accent)]" />
          I’m a CSI member
        </label>

        {/* Honeypot for bots: hidden from people and screen readers. */}
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Website
            <input type="text" name="website" tabIndex={-1} autoComplete="off" />
          </label>
        </div>
      </div>

      <button
        type="submit"
        aria-disabled={pending}
        className="btn-primary mt-7 inline-flex min-h-14 w-full items-center justify-between gap-3 bg-ink px-5 font-semibold text-paper aria-disabled:cursor-progress"
      >
        {pending ? copy.sending : copy.submit}
        {pending ? <span aria-hidden className="spinner size-4 rounded-full border-2 border-paper/40 border-t-paper" /> : <ArrowRight />}
      </button>
      <p aria-live="polite" className="sr-only">
        {pending ? copy.sending : ""}
      </p>
      <p className="mt-4 text-[0.875rem] leading-snug text-ink-soft">{copy.privacy}</p>
    </form>
  );
}

function Field({
  name,
  label,
  error,
  hint,
  optional,
  ...input
}: {
  name: string;
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name">) {
  const describedBy = error ? `${name}-error` : hint ? `${name}-hint` : undefined;
  return (
    <div>
      <label htmlFor={name} className="block text-[0.9375rem] font-semibold">
        {label}
        {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </label>
      <input
        id={name}
        name={name}
        type="text"
        required={!optional}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className="field-box mt-2 block h-14 w-full border bg-paper px-4 text-lg placeholder:text-ink-faint"
        {...input}
      />
      {error ? (
        <FieldError id={`${name}-error`} message={error} />
      ) : (
        hint && (
          <p id={`${name}-hint`} className="mt-2 text-[0.875rem] leading-snug text-ink-soft">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <p id={id} className="field-error mt-2 flex gap-2 text-[0.9375rem] leading-snug">
      <svg viewBox="0 0 16 16" aria-hidden className="mt-[0.2em] size-4 shrink-0" fill="none">
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 4.5v4.2M8 10.6v.9" stroke="currentColor" strokeWidth="1.6" />
      </svg>
      <span>{message}</span>
    </p>
  );
}
