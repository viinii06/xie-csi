// Wording for the public event registration page (/register/<event-slug>).

export const registrationCopy = {
  notConfigured: "Registration isn’t set up on this site yet. Please try again later.",
  closed: "Registration for this event is closed.",
  closedHint: "Follow XIE-CSI for the next event.",
  submit: "Register",
  sending: "Registering…",
  yearOptions: ["FE", "SE", "TE", "BE", "Other"],
  privacy: "Your details are used only for this event: attendance, certificates and event updates.",
  errors: {
    fixFields: "Please fix the highlighted fields.",
    fullName: "Enter your full name.",
    email: "Enter an email address like name@example.com.",
    phone: "Enter a 10-digit phone number.",
    college: "Enter your college.",
    department: "Enter your department.",
    year: "Choose your year.",
    answerRequired: (label: string) => `Please answer: ${label}`,
    failed: "Something went wrong. Your registration was not saved. Please try again.",
  },
  rpcErrors: {
    event_not_found: "This event could not be found.",
    registration_closed: "Registration for this event has closed.",
    event_full: "Sorry, this event is full.",
    invalid_details: "Some details look wrong. Please check them and try again.",
  },
  done: {
    title: "You’re registered",
    emailSent: (email: string) => ({ before: "A confirmation is on its way to ", email, after: ". Check spam if you don’t see it." }),
    emailFailed: "Your seat is saved, but the confirmation email couldn’t be sent. No need to register again.",
    already: (email: string) => ({ before: "", email, after: " is already registered for this event. No need to register again." }),
    alreadyTitle: "Already registered",
  },
};
