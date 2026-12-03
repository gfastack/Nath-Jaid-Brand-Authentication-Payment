// Customer-facing order and account copy, transcribed from brand/voice.md ("Order and Account Copy").
import type { Enums } from '../lib/server/database.types';

export type OrderStatus = Enums<'order_status'>;

export const orderStatusCopy: Record<OrderStatus, { label: string; line: string }> = {
  pending_payment: { label: 'Confirming payment', line: "We're confirming your payment. This usually takes a moment." },
  paid: { label: 'Preparing your order', line: 'Your candles are being prepared and will ship soon.' },
  fulfilled: { label: 'On its way', line: 'Your order has shipped. Tracking details are below.' },
  expired: { label: 'Checkout not completed', line: 'This checkout closed before payment, so nothing was charged.' },
  cancelled: { label: 'Cancelled', line: 'This order was cancelled and refunded in full.' },
  refunded: { label: 'Refunded', line: 'This order was refunded in full. Your bank may take a few days to show it.' },
  partially_refunded: {
    label: 'Partly refunded',
    line: 'Part of this order was refunded. Your bank may take a few days to show it.',
  },
};

export const accountCopy = {
  signIn: 'Welcome back.',
  signUp: 'Create your account.',
  checkEmailToConfirm: 'Check your email to confirm your account.',
  magicLinkSent: 'Check your email for a sign-in link.',
  resetSent: 'If an account uses that email, a reset link is on its way.',
  wrongPassword: "That email and password don't match. Try again, or reset your password.",
  deletionRequested:
    "We've received your request. We'll close your account and email you when it's done. Order records are kept as the law requires.",
  guestWelcome: 'Checking out as a guest is always welcome.',
  checkoutCancelled: 'Your bag is just as you left it.',
  confirmationHeading: 'Thank you — your candles are reserved.',
  checkoutUnavailable: 'Checkout is resting for now.',
};

/** Notices shown on the sign-in page after a redirect (`?notice=…`). */
export const signInNotices: Record<string, string> = {
  'link-expired': 'That link has expired or was already used. Sign in, or request a new link below.',
  'password-updated': 'Your password has been updated. Sign in with your new password.',
  'signed-out': "You're signed out.",
  'confirm-email': 'Confirm your email address first — the link is in your inbox.',
};
