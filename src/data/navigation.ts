// Navigation and footer links, from brand/website-direction.md.
import { activeCollection } from './catalog';

export interface NavLink {
  label: string;
  href: string;
}

export const primaryNav: NavLink[] = [
  { label: 'Home', href: '/' },
  { label: 'Shop', href: `${activeCollection.route}#shop` },
  { label: 'Collection', href: activeCollection.route },
  { label: 'Our Story', href: '/about' },
  { label: 'Contact', href: '/contact' },
];

export const bagLink: NavLink = { label: 'Bag', href: '/bag' };

/** Shown while signed out; signed in, the header shows the customer's first name instead. */
export const accountLink: NavLink = { label: 'Sign in', href: '/account/sign-in' };

export const helpLinks: NavLink[] = [
  { label: 'Your account', href: '/account' },
  { label: 'Shipping', href: '/policies/shipping' },
  { label: 'Returns & refunds', href: '/policies/returns' },
  { label: 'Privacy', href: '/policies/privacy' },
  { label: 'Terms', href: '/policies/terms' },
];

// Placeholders until official handles exist: each links to the platform homepage.
export const socialLinks: NavLink[] = [
  { label: 'Instagram', href: 'https://www.instagram.com/' },
  { label: 'TikTok', href: 'https://www.tiktok.com/' },
  { label: 'Pinterest', href: 'https://www.pinterest.com/' },
  { label: 'YouTube', href: 'https://www.youtube.com/' },
];
