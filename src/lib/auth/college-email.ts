// Members sign in with their college Google Workspace address only:
// name@xavier.ac.in or name@<department>.xavier.ac.in (e.g. @student.xavier.ac.in).
// The same rule is a check constraint on public.members (members_college_email).
// No "server-only": the login form uses it too, to answer instantly.

export const COLLEGE_DOMAIN = "xavier.ac.in";

const COLLEGE_EMAIL = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)*xavier\.ac\.in$/;

export const normaliseEmail = (v: string) => v.trim().toLowerCase();

export const isCollegeEmail = (v: string) => COLLEGE_EMAIL.test(normaliseEmail(v));
