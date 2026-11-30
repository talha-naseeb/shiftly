# Shiftly marketing website

Static site — no build step. Open `index.html` (English, LTR) or `ar.html`
(Arabic, RTL) directly, or serve the folder with any static host:

```bash
npx serve website          # from the repo root, or
python3 -m http.server --directory website 8080
```

## Files

- `index.html` — English landing page (hero, features, how it works, pricing, demo form)
- `ar.html` — Arabic mirror with full RTL layout
- `styles.css` — Theme 2 (Emerald + Sand) tokens, shared by both pages
- `script.js` — demo-form toast confirmation

## Before going live — deploy-time TODOs

1. **Login links** point at `http://localhost:3001` (local panel). Replace with
   the production panel URL in both HTML files (marked with
   `Deploy-time` comments).
2. **App links** ("Get the app") point at `#demo` as placeholders. Replace
   with the real App Store / Google Play listings once published.
3. **Demo form has no backend.** Submitting only shows a confirmation toast —
   no lead is stored or emailed anywhere. Wire the form to a real endpoint
   (CRM, form service, or a backend route) before using the page for lead
   capture. The confirmation copy in both pages already says the team follows
   up by email, so do not publish until the wiring exists.
4. Pricing copy intentionally avoids hard prices; plan names and seat counts
   match the product plans (Business Starter ≤10 seats, Business Growth ≤50,
   Enterprise custom).
