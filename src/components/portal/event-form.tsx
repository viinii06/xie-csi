"use client";

import { useActionState, useEffect, useRef } from "react";
import { saveEvent, type EventFormState } from "@/app/dashboard/events/actions";

// Values the form starts with, already formatted for the inputs.
export type EventFormValues = {
  title: string;
  slug: string;
  summary: string;
  description: string;
  venue: string;
  led_by: string;
  starts_on: string;
  ends_on: string;
  session_count: string;
  daily_start: string;
  daily_end: string;
  capacity: string;
  min_sessions_for_certificate: string;
  certify_walk_ins: boolean;
  registration_open: boolean;
  registration_closes_at: string;
  extra_questions: string;
  status: string;
};

const initial: EventFormState = { status: "idle" };

// Create or edit an event. The server re-checks every value; the browser only
// catches obviously missing fields.
export function EventForm({
  eventId,
  defaults,
  slugLocked,
}: {
  eventId: string | null;
  defaults: EventFormValues;
  slugLocked: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveEvent.bind(null, eventId), initial);
  const alertRef = useRef<HTMLParagraphElement>(null);
  const savedRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state.status === "error") alertRef.current?.focus();
    if (state.status === "saved") savedRef.current?.focus();
  }, [state]);

  const error = state.status === "error" ? state : null;
  const v = (k: keyof EventFormValues) => (error ? (error.values[k] ?? "") : String(defaults[k]));
  const checked = (k: "certify_walk_ins" | "registration_open") => (error ? error.values[k] === "on" : defaults[k]);
  const fe = (k: string) => error?.fields?.[k];

  return (
    <form
      key={error ? JSON.stringify(error.values) : state.status === "saved" ? state.at : "fresh"}
      action={formAction}
      onSubmit={(e) => {
        if (pending) e.preventDefault();
      }}
      aria-busy={pending}
      className="border border-ink bg-paper p-5 md:p-7"
    >
      {error && (
        <p ref={alertRef} tabIndex={-1} role="alert" className="field-error mb-5 border-b border-rule pb-4 font-semibold leading-snug outline-none">
          {error.message}
        </p>
      )}
      {state.status === "saved" && (
        <p ref={savedRef} tabIndex={-1} role="status" className="mb-5 border-b border-rule pb-4 font-semibold leading-snug outline-none">
          Saved.
        </p>
      )}

      <Group title="Basics">
        <Field name="title" label="Title" defaultValue={v("title")} error={fe("title")} />
        <Field
          name="slug"
          label="Link name"
          optional
          defaultValue={v("slug")}
          error={fe("slug")}
          readOnly={slugLocked}
          hint={
            slugLocked
              ? "Locked once published, so shared registration links keep working."
              : "Used in the registration link: /register/<link name>. Left empty, it's made from the title."
          }
        />
        <Field name="summary" label="One-line summary" optional defaultValue={v("summary")} />
        <Area name="description" label="Description" optional rows={4} defaultValue={v("description")} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field name="venue" label="Venue" optional defaultValue={v("venue")} />
          <Field name="led_by" label="Led by" optional defaultValue={v("led_by")} />
        </div>
      </Group>

      <Group title="Schedule">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field name="starts_on" label="First day" type="date" defaultValue={v("starts_on")} error={fe("starts_on")} />
          <Field name="ends_on" label="Last day" type="date" optional defaultValue={v("ends_on")} error={fe("ends_on")} hint="Empty for a one-day event." />
          <Field name="daily_start" label="Starts at (IST)" type="time" optional defaultValue={v("daily_start")} error={fe("daily_start")} />
          <Field name="daily_end" label="Ends at (IST)" type="time" optional defaultValue={v("daily_end")} error={fe("daily_end")} />
        </div>
        <Field
          name="session_count"
          label="Sessions"
          type="number"
          inputMode="numeric"
          min={1}
          max={60}
          optional
          defaultValue={v("session_count")}
          error={fe("session_count")}
          hint="How many times attendance is taken. Empty means one per day."
        />
      </Group>

      <Group title="Registration">
        <Check name="registration_open" label="Registration is open" defaultChecked={checked("registration_open")} hint="Only takes effect while the event is published." />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            name="capacity"
            label="Seats"
            type="number"
            inputMode="numeric"
            min={1}
            optional
            defaultValue={v("capacity")}
            error={fe("capacity")}
            hint="Registration stops when full. Empty for no limit."
          />
          <Field
            name="registration_closes_at"
            label="Closes at (IST)"
            type="datetime-local"
            optional
            defaultValue={v("registration_closes_at")}
            error={fe("registration_closes_at")}
            hint="Empty: open until the last day."
          />
        </div>
        <Area
          name="extra_questions"
          label="Extra questions"
          optional
          rows={3}
          defaultValue={v("extra_questions")}
          hint="One question per line, added to the standard form. End a line with * to make it required."
        />
      </Group>

      <Group title="Certificates">
        <Field
          name="min_sessions_for_certificate"
          label="Sessions needed for a certificate"
          type="number"
          inputMode="numeric"
          min={1}
          optional
          defaultValue={v("min_sessions_for_certificate")}
          error={fe("min_sessions_for_certificate")}
          hint="Empty means every session."
        />
        <Check name="certify_walk_ins" label="Walk-ins can get a certificate" defaultChecked={checked("certify_walk_ins")} />
      </Group>

      <Group title="Status" last>
        <div>
          <label htmlFor="status" className="block text-[0.9375rem] font-semibold">
            Status
          </label>
          <select id="status" name="status" defaultValue={v("status")} className="field-box mt-2 block h-12 w-full border bg-paper px-4 sm:w-64">
            <option value="draft">Draft: only the committee sees it</option>
            <option value="published">Published: on the homepage until it ends</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </Group>

      <button
        type="submit"
        aria-disabled={pending}
        className="btn-primary mt-7 inline-flex min-h-12 items-center gap-3 bg-ink px-5 font-semibold text-paper aria-disabled:cursor-progress"
      >
        {pending ? "Saving…" : eventId ? "Save changes" : "Create event"}
        {pending && <span aria-hidden className="spinner size-4 rounded-full border-2 border-paper/40 border-t-paper" />}
      </button>
      <p aria-live="polite" className="sr-only">
        {pending ? "Saving" : ""}
      </p>
    </form>
  );
}

function Group({ title, last, children }: { title: string; last?: boolean; children: React.ReactNode }) {
  return (
    <fieldset className={`grid gap-5 ${last ? "" : "mb-7 border-b border-rule pb-7"}`}>
      <legend className="mb-4 text-[0.875rem] font-semibold uppercase tracking-[0.08em] text-ink-soft">{title}</legend>
      {children}
    </fieldset>
  );
}

type Common = { name: string; label: string; error?: string; hint?: string; optional?: boolean };

function Label({ name, label, optional }: Common) {
  return (
    <label htmlFor={name} className="block text-[0.9375rem] font-semibold">
      {label}
      {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
    </label>
  );
}

function Help({ name, error, hint }: Common) {
  if (error)
    return (
      <p id={`${name}-error`} className="field-error mt-2 text-[0.9375rem] leading-snug">
        {error}
      </p>
    );
  return hint ? (
    <p id={`${name}-hint`} className="mt-2 text-[0.875rem] leading-snug text-ink-soft">
      {hint}
    </p>
  ) : null;
}

function Field({ name, label, error, hint, optional, ...input }: Common & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name">) {
  return (
    <div>
      <Label name={name} label={label} optional={optional} />
      <input
        id={name}
        name={name}
        type="text"
        required={!optional}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${name}-error` : hint ? `${name}-hint` : undefined}
        className="field-box mt-2 block h-12 w-full border bg-paper px-4 read-only:text-ink-soft"
        {...input}
      />
      <Help name={name} label={label} error={error} hint={hint} />
    </div>
  );
}

function Area({ name, label, hint, optional, ...input }: Common & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "name">) {
  return (
    <div>
      <Label name={name} label={label} optional={optional} />
      <textarea
        id={name}
        name={name}
        aria-describedby={hint ? `${name}-hint` : undefined}
        className="field-box mt-2 block w-full border bg-paper px-4 py-3"
        {...input}
      />
      <Help name={name} label={label} hint={hint} />
    </div>
  );
}

function Check({ name, label, hint, defaultChecked }: { name: string; label: string; hint?: string; defaultChecked: boolean }) {
  return (
    <div>
      <label className="flex min-h-11 items-center gap-3 font-semibold">
        <input
          type="checkbox"
          name={name}
          defaultChecked={defaultChecked}
          aria-describedby={hint ? `${name}-hint` : undefined}
          className="size-5 accent-[var(--color-accent)]"
        />
        {label}
      </label>
      {hint && (
        <p id={`${name}-hint`} className="text-[0.875rem] leading-snug text-ink-soft">
          {hint}
        </p>
      )}
    </div>
  );
}
