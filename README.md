# TakeHomeCalc

Static fee and reverse-pricing calculator covering 9 payment processors, Merchants of Record, and marketplaces (2026 fee schedules).

## What It Covers

- **9 platforms**: Stripe, PayPal, Gumroad (Direct and Discover), Paddle, Polar.sh, Lemon Squeezy (with March 31, 2027 wind-down migration comparisons), Etsy (including 12% and 15% Offsite Ads tiers), Upwork, and Fiverr.
- **Forward and reverse math**: Compute net payout from a list price, or work backward from a target net payout to the required gross price (verified within $0.02 across all platforms and toggles).
- **Client-side execution**: All calculations run locally in the browser using `src/calc.mjs`. No backend, no account wall, no tracking cookies.
- **Zero-dependency static build**: Generated with Node.js ES modules (`node build.mjs`) and checked with `node verify.mjs`.

## Local Development

```bash
npm run build
npm run verify
npm run serve
```

## Project Structure

- `data/platforms.json`: Published 2026 fee schedules, official source URLs, practical gotchas, comparison pairs, and reverse-pricing targets.
- `src/calc.mjs`: Shared forward and reverse calculation engine used by both build-time SSR and browser hydration.
- `build.mjs`: Generates static HTML pages, assets, `sitemap.xml`, and `robots.txt` into `dist/`.
- `verify.mjs`: Runs forward/reverse math checks, SSR parity checks, JSON-LD validation, and internal link resolution against `dist/`.
