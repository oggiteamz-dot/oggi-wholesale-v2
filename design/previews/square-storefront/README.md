# Square storefront — clickable preview (Dec 10 2026)

What a wholesaler's storefront in OGGI Wholesale V2 could look like when it is full, built with Square's
real approved product images (Desk, Square Wholesale) and Square's official logo (square branding.pdf).

- Open `index.html` in a browser. Everything is clickable: billboard, categories, search, colour filter,
  sort, product page (colours, size series S1 M2 L1 XL1 XXL1, bulk price tiers), order basket, send order.
- Prices, fabrics and stock are SAMPLES. "Send order on WhatsApp" is simulated (nothing is sent).
- Hosted preview: Claude artifact "Square Wholesale Storefront".
- Not wired into the app yet. To make it real, the V2 catalog link page (`/c/:token`, js/views/buyer.js)
  would take this layout: billboard + featured + category tiles + full grid + order drawer.
