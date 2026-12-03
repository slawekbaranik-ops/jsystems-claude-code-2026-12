# Design Guidelines: JSystems brand

Extracted from https://jsystems.pl/ on 2026-12-03 with the `create-design-system` skill (Playwright CLI, Chrome, 1440px viewport, cookie consent denied). The machine-readable source of truth is [`assets/design-tokens.json`](../assets/design-tokens.json).

## Assets

| File | Purpose |
|---|---|
| [`../assets/homepage.png`](../assets/homepage.png) | Full-page reference screenshot of the homepage (clean, no overlays) |
| [`../assets/logo.svg`](../assets/logo.svg) | Colored wordmark (230×72, grey `#656263` + red `#ED1C24`) |
| [`../assets/favicon.png`](../assets/favicon.png) | Favicon: red/grey dot mark |
| [`../assets/design-tokens.json`](../assets/design-tokens.json) | Design tokens (colors, type, spacing, radii, components) |

> Logo and favicon are JSystems brand assets. Verify usage rights before using or redistributing them.

## Colors

### Brand

| Token | Hex | Usage |
|---|---|---|
| `brand.primary` | `#800000` | Main UI color: primary buttons, search button, active nav, brand text, contact band, promo bar |
| `brand.primaryTranslucent` | `rgba(128,0,0,0.92)` | Top promo bar |
| `brand.logoRed` | `#ED1C24` | Only inside the logo / favicon mark; do not use for UI |
| `brand.logoGrey` | `#656263` | Logo wordmark |
| `brand.accent` | `#EDC82B` | Rating stars |
| `brand.success` | `#2E7D32` | "Gwarantowany" (guaranteed) badge text |
| `brand.error` | `#C23B3B` | Error / strike-through prices |
| `brand.warning` | `#F57F17` | Warning states |
| `brand.info` | `#006EE9` | Informational accents |

### Backgrounds

| Token | Value | Usage |
|---|---|---|
| `background.default` | `#FFFFFF` | Light sections, cards, inputs |
| `background.dark` | `#0B0F1A` | Dark sections ("Najbliższe terminy gwarantowane", course grid) |
| `background.darkAlt` | `#111827` | Rows / panels inside dark sections |
| `background.light` | `#F5F5F5` | Subtle light surfaces |
| `background.successSoft` | `#E8F5E9` | Guaranteed badge background |
| `background.glass` | `rgba(255,255,255,0.15)` | Glass pills/chips on dark/hero backgrounds |
| `background.glassSubtle` | `rgba(255,255,255,0.04)` | Cards on dark sections |

### Text

| Token | Value | Usage |
|---|---|---|
| `text.primary` | `#000000` | Body text on light |
| `text.secondary` | `#333333` | Inputs, secondary copy |
| `text.muted` | `#888888` | Captions |
| `text.onDark` | `#FFFFFF` | Headings/body on dark and maroon |
| `text.onDarkSecondary` / `Muted` / `Subtle` | white at 85% / 60% / 50% | Hierarchy on dark sections |
| `text.priceOnDark` | `#FF7A7A` | Prices on dark rows |

## Typography

- **Family:** `Poppins, "Poppins Fallback", Arial, sans-serif`. Poppins loads from **Google Fonts** (weights 400, 500, 700, 800; italic 400, 700). It was not downloaded: it is a third-party CDN font, and you can load it the same way via `https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,400;0,500;0,700;0,800;1,400;1,700&display=swap` (Poppins is OFL-licensed).
- The site defines a metric-matched `@font-face "Poppins Fallback"` using local Arial with `size-adjust` (~104–109%) to limit layout shift.
- **Icons:** Font Awesome 6 Free (self-hosted by the site; not copied). Use the official Font Awesome package if icons are needed.
- No custom brand font files were downloaded.

| Role | Size | Weight | Line height |
|---|---|---|---|
| Hero highlight / pill text | 25.6px, uppercase | 800 | normal |
| Section / card title (H2) | 22px | 800 | 28.6px (1.3) |
| Sub-heading (H3) | 18px | 700 | 22.5px (1.25) |
| Nav (primary) | 18px | 700 | normal |
| Nav (secondary), buttons | 16–17px | 500–700 | normal |
| Body | 16px | 400 | normal |
| Badges, inputs small | 14px | 500–700 | 14px |
| Contact numbers | 28px | 800 | 28px |

Weight scale: 400 regular, 500 medium, 600 semibold, 700 bold, 800 extrabold. Headings are heavy (700–800); the brand reads bold.

## Spacing

Base unit **4px**; common values 8, 12, 16, 20, 24, 32, 40, 50px. Sections use generous vertical padding: 70px (light sections) to 90px (contact band). Header padding is `20px 50px`. Content containers cap at **1100px**.

## Border radius

| Token | Value | Usage |
|---|---|---|
| `none` | 0 | Search button, full-bleed bands |
| `sm` | 6px | Small chips |
| `md` | 8px | Inputs and textarea |
| `lg` | 12px | Course cards on dark |
| `xl` | 16px | Feature cards / panels (very common) |
| `badge` | 20px | Status badges |
| `pill` | 50px | **All CTA buttons**: the dominant radius |
| `circle` | 50% | Icon buttons, carousel arrows, avatars |

## Components

- **Promo bar:** full width, `rgba(128,0,0,0.92)`, white 16px text, padding `11px 24px`, sits above the header.
- **Header:** transparent over the hero, logo at left (230×72), nav at right: 18px/700 black items, active/"HOT" items in `#800000`; secondary links 16px/500; small search input.
- **Primary button:** `#800000` bg, white text, pill radius 50px, 700 weight, padding ~`14px 36px`.
- **Inverse button** (on maroon/dark/hero): white bg, `#800000` text, pill, `0 4px 25px rgba(0,0,0,.25)` shadow, padding `14px 40px`, 18px/700.
- **Card button** ("Przejdź"): white bg, maroon text, pill, `12px 35px`, 17px/600.
- **Search button:** maroon, square corners, `16px 30px`, 700, attached to a white input.
- **Icon/carousel button:** white circle, maroon icon, 1px `#E6E6E6` border, `0 4px 14px rgba(0,0,0,.12)` shadow.
- **Inputs / textarea:** white, no border, 8px radius, `14px 18px` padding, 16px text; placed on the maroon contact band.
- **Dark section:** `#0B0F1A` background with white 22px/800 titles, rows on `#111827`, cards `rgba(255,255,255,.04)` with `1px rgba(255,255,255,.08)` border and 12px radius.
- **Status badge "Gwarantowany":** `#E8F5E9` bg, `#2E7D32` text, 14px/700, 20px radius, `5px 13px`.
- **Contact band / footer top:** `#800000` with a subtle particle texture, white 28px/800 phone/email links, centered layout.

## Logo usage

- Use [`assets/logo.svg`](../assets/logo.svg) at top left of the header on light or transparent backgrounds, at its natural 230×72 ratio (min. ~140px wide).
- The logo has grey text (`#656263`), which has poor contrast on dark or maroon backgrounds. No inverted variant was found on the homepage; on dark surfaces use a white-filled copy (replace the `#656263` fills with `#FFFFFF`, keep the red mark) and verify it with the brand owner.
- Don't recolor the red mark (`#ED1C24`) to maroon, and don't stretch it.

## Visual style summary

JSystems presents itself as a confident, professional IT and AI training provider. A deep **maroon (`#800000`)** carries all calls to action and brand bands, set against crisp white sections and **near-black navy dark sections** that give AI/tech content a modern, premium feel. Typography is **Poppins in heavy weights (700–800)**, which makes headings bold and direct. The shapes are soft and friendly: pill-shaped buttons, 12–16px card radii and circular controls, with light glassmorphism (`rgba(255,255,255,.04–.15)`) on dark backgrounds. The overall tone is trustworthy and energetic, with conversion-focused CTAs.
