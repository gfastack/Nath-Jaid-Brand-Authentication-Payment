// On-page validation for forms.
// - [data-validate]: validates and confirms on the page; nothing is sent until a provider is connected.
// - [data-validate-submit]: validates, then submits to the server (account and admin forms).
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function errorFor(control: Control): string | null {
  const value = control.value.trim();
  if (control.required && !value) {
    return control.dataset.requiredMessage ?? 'Please fill in this field.';
  }
  if (control.type === 'email' && value && !EMAIL_PATTERN.test(value)) {
    return 'Please enter an email address like name@example.com.';
  }
  const minLength = control instanceof HTMLSelectElement ? -1 : control.minLength;
  if (minLength > 0 && control.value.length > 0 && control.value.length < minLength) {
    return `Please use at least ${minLength} characters.`;
  }
  return null;
}

/** Shows every field's error and returns the first invalid field, if any. */
function validate(controls: Control[]): Control | null {
  let firstInvalid: Control | null = null;
  for (const control of controls) {
    const message = errorFor(control);
    showError(control, message);
    if (message && !firstInvalid) firstInvalid = control;
  }
  return firstInvalid;
}

function liveRecheck(controls: Control[]): void {
  for (const control of controls) {
    // Re-check a field once it has been flagged, so the message clears as the visitor fixes it.
    const recheck = () => {
      if (control.getAttribute('aria-invalid') === 'true') showError(control, errorFor(control));
    };
    control.addEventListener('input', recheck);
    control.addEventListener('blur', recheck);
  }
}

function fieldsOf(form: HTMLFormElement): Control[] {
  return Array.from(form.querySelectorAll<Control>('input, textarea, select')).filter(
    (c) => c.id && c.type !== 'hidden' && !c.disabled,
  );
}

function showError(control: Control, message: string | null): void {
  const errorEl = document.getElementById(`${control.id}-error`);
  if (!errorEl) return;
  if (message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
    control.setAttribute('aria-invalid', 'true');
  } else {
    errorEl.textContent = '';
    errorEl.hidden = true;
    control.removeAttribute('aria-invalid');
  }
}

function initForm(form: HTMLFormElement): void {
  const controls = fieldsOf(form);
  const success = form.parentElement?.querySelector<HTMLElement>('[data-form-success]');
  liveRecheck(controls);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const firstInvalid = validate(controls);
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }
    form.reset();
    if (success) {
      form.hidden = true;
      success.hidden = false;
      success.focus();
    }
  });
}

function initSubmitForm(form: HTMLFormElement): void {
  liveRecheck(fieldsOf(form));

  form.addEventListener('submit', (event) => {
    // Validate only the fields this submit button needs (e.g. the magic-link button skips the password).
    const submitter = (event as SubmitEvent).submitter as HTMLButtonElement | null;
    const skip = submitter?.dataset.skipValidation?.split(' ') ?? [];
    const controls = fieldsOf(form).filter((c) => !skip.includes(c.name));
    fieldsOf(form)
      .filter((c) => skip.includes(c.name))
      .forEach((c) => showError(c, null));

    const firstInvalid = validate(controls);
    if (firstInvalid) {
      event.preventDefault();
      firstInvalid.focus();
      return;
    }
    // Guard against double submits while the server responds.
    if (form.dataset.submitting) {
      event.preventDefault();
      return;
    }
    form.dataset.submitting = 'true';
    window.setTimeout(() => delete form.dataset.submitting, 8000);
  });

  // Server-rendered errors: move focus to the first invalid field.
  form.querySelector<Control>('[aria-invalid="true"]')?.focus();
}

document.querySelectorAll<HTMLFormElement>('form[data-validate]').forEach(initForm);
document.querySelectorAll<HTMLFormElement>('form[data-validate-submit]').forEach(initSubmitForm);
