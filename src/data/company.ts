// Transcribed from brand/README.md (company details, mission, promise) and brand/voice.md (tagline).
export const company = {
  name: 'NATH & JAID',
  legalName: 'Nath & Jaid Fragrances',
  email: 'info@nathjaid.com',
  freeShippingThreshold: 35,
  /** Flat shipping rate for orders under the threshold. */
  shippingFlatRate: 6,
  shipToCountries: ['US'],
  currency: 'usd',
  /** Applied to candles only, never to shipping. */
  salesTaxPercent: 3.25,
  processingTime: 'Ships within 2–3 business days',
  /** Card statement descriptor (max 22 characters), set in the Stripe Dashboard. */
  statementDescriptor: 'NATH AND JAID',
  tagline: 'Light the moment.',
  descriptor: 'Seasonal candles & home fragrance',
  mission: 'To transform everyday spaces through fragrances inspired by seasons, memories, and meaningful moments.',
  promise: [
    { title: 'A memorable fragrance', text: 'Scents with clear personalities rather than generic names.' },
    { title: 'A beautiful object', text: 'A candle that looks good even when it is not burning.' },
    { title: 'A feeling', text: 'A fragrance that evokes a place, season, mood, or memory.' },
  ],
};
