# NATH & JAID Voice

## How We Sound

The brand voice is:

- **Warm** — speak like someone inviting a customer into a beautifully scented room.
- **Simple** — avoid unnecessary marketing language.
- **Sensory** — help customers imagine the fragrance and atmosphere.
- **Confident** — state the value clearly without overselling.
- **Emotional** — describe the mood a scent creates, not only its ingredients.

Use concise copy. Premium consumer brands often communicate with fewer words.

## Primary Tagline

> **Light the moment.**

Use this as the main brand line. Do not overcrowd a page with multiple taglines.

## Campaign Language

- A scent for every season.
- Make the room feel different.
- Fragrance for the moments you want to keep.
- Fall Collection: **The season for staying in.**

## Copy Examples

Avoid:

> Experience the ultimate luxury candle made from premium ingredients.

Prefer:

> Creamy vanilla, golden amber, and soft sandalwood — made for slow evenings at home.

Avoid:

> Our innovative candles provide an incredible aromatic experience.

Prefer:

> Light it when the evening starts to slow down.

Avoid:

> Buy our new fall candle collection today!

Prefer:

> Fall has arrived. Meet four scents made for cooler nights, warm drinks, and staying in.

## Order and Account Copy

Commerce copy stays calm and plain: say what happened and what happens next. No exclamation marks, no urgency.

### Order statuses

| Status | Label | Line |
|---|---|---|
| `pending_payment` | Confirming payment | We're confirming your payment. This usually takes a moment. |
| `paid` | Preparing your order | Your candles are being prepared and will ship soon. |
| `fulfilled` | On its way | Your order has shipped. Tracking details are below. |
| `expired` | Checkout not completed | This checkout closed before payment, so nothing was charged. |
| `cancelled` | Cancelled | This order was cancelled and refunded in full. |
| `refunded` | Refunded | This order was refunded in full. Your bank may take a few days to show it. |
| `partially_refunded` | Partly refunded | Part of this order was refunded. Your bank may take a few days to show it. |

### Stock messages

- Low stock: “Only a few left”
- Sold out: “Sold out”
- In the bag: “Sold out — remove it to check out.”
- Short at checkout: “Only [n] [candle] left — we've kept your bag as it was. Update the quantity to continue.” (When none are left: “[Candle] has just sold out — remove it to continue.”)

### Checkout

- Cancelled checkout, back in the bag: “Your bag is just as you left it.”
- Guest prompt in the bag: “Checking out as a guest is always welcome.”
- Confirmation heading: “Thank you — your candles are reserved.”
- Checkout unavailable: “Checkout is resting for now.”

### Account

- Sign in: “Welcome back.”
- Create account: “Create your account.” Then: “Check your email to confirm your account.”
- Magic link sent: “Check your email for a sign-in link.”
- Password reset sent: “If an account uses that email, a reset link is on its way.”
- Wrong email or password: “That email and password don't match. Try again, or reset your password.”
- Account greeting: “Hello, [first name].”
- Close account request: “We've received your request. We'll close your account and email you when it's done. Order records are kept as the law requires.”

### Authentication emails

Subject lines and body copy for the account emails (templates in `supabase/templates/`):

| Email | Subject | Body |
|---|---|---|
| Confirm sign-up | Confirm your NATH & JAID account | Welcome. Confirm your email to finish creating your account. |
| Magic link | Your NATH & JAID sign-in link | Here's your sign-in link. It works once and expires soon. |
| Reset password | Reset your NATH & JAID password | Choose a new password with the link below. If you didn't ask for this, you can ignore this email. |
| Change email | Confirm your new email | Confirm this address to use it for your NATH & JAID account. |

## Writing Rules

- Use realistic NATH & JAID copy; never use lorem ipsum.
- Favor short, evocative sentences over long sales copy.
- Describe rooms, rituals, seasons, memories, and moods.
- Avoid hype, superlatives, corporate language, and aggressive sales pressure.
- Keep product facts accurate and consistent with the product files.
