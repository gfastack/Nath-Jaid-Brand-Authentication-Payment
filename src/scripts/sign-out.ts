// Every sign-out form empties the local bag first, so the next person on this device starts fresh.
import { clearBag } from './bag';

document.querySelectorAll<HTMLFormElement>('form[data-sign-out]').forEach((form) => {
  form.addEventListener('submit', () => clearBag());
});
