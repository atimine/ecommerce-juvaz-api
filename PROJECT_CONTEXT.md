# Juvaz backend handoff

Updated 2026-12-18. Admin variant creation and updates are implemented.

## API documentation

Public detail requests use slugs at `GET /api/categories/:slug` and `GET /api/products/:slug`. Admin lookups and writes continue to use numeric IDs.

Run npm start and open /api-docs/ on the API server. The OpenAPI document is at /api-docs.json. Update src/openapi.js when adding routes and run node --test test/openapi.test.js to check coverage.

## Scope and decisions

Juvaz is an Uzbek natural oils store. This repository covers storefront and admin **backend APIs only**. A separate team handles the visual dashboard and storefront.

- Continue the modular JavaScript project. Keep Node.js, ES modules, Express, PostgreSQL, Prisma 7, Zod, JWT, bcrypt, Multer and Sharp. No Docker or TypeScript application code. Keep the existing Prisma configuration.
- The client's Uzbek specification is `../JUVAZ_UZ_Texnik_Shart_TTZ.docx` on the local Desktop. Sections 3–6 cover commerce and administration. The document describes a broader scope than the agreed release. Keep the current stack despite its Django proposal.
- Use the specification for business rules and the [dashboard](https://juvaz-dashboard.vercel.app/) for integration context. Both are evolving. Prioritize practical store operations and the user's decisions. Confirm ambiguous features before building them.
- Payment and delivery integrations are explicitly on hold until requested. Real-time updates are also postponed. Keep the current REST approach. AI, automated calls, marketplace integrations and advanced marketing remain outside current work.
- Inspect existing files first. Preserve working functionality. Never expose secrets or password hashes, reset the database or delete migrations. Use Zod and transactions for critical writes. Skip routine Postman walkthroughs.

## Running locally

- Root entry point is `app.js`. Use `npm run dev` or `npm start`. The intended local port is 3000. The code falls back to 5000 without `PORT`.
- Prisma connects through `src/config/db.js`. Schema and migrations live in `prisma/`. Validate with `npx prisma validate --config prisma7.config.ts`.
- Copy missing keys from `.env.example` into the ignored `.env`. Use a strong random JWT secret. Configure Eskiz credentials, sender and approved message template with a `{code}` placeholder. Restart the API after editing the environment.

### SMS sign-in

- For an Eskiz test account, use `NODE_ENV=development`, `ESKIZ_TEST_MODE=true` and `SMS_MOCK=false`. Eskiz receives exactly `This is test from Eskiz`. The OTP appears in the private server console after queueing. This tests delivery only and cannot establish phone ownership. Disable ESKIZ_TEST_MODE before production.

- In local development set `NODE_ENV=development` and `SMS_MOCK=true` to print the OTP in the server terminal. Missing Eskiz credentials or sender also trigger this fallback in development. Keep development logs private. Restart after changing environment settings.
- For live delivery set `SMS_MOCK=false`, ESKIZ_EMAIL, ESKIZ_PASSWORD, ESKIZ_FROM and an approved ESKIZ_TEMPLATE containing `{code}`. ESKIZ_AUTH_URL and ESKIZ_SEND_URL optionally override the default Eskiz endpoints. Production ignores the mock flag.

- Apply migrations with `npx prisma migrate deploy --config prisma7.config.ts` and regenerate the client with `npx prisma generate --config prisma7.config.ts`.
- POST `/api/auth/send-otp` with a phone in +998XXXXXXXXX format. POST `/api/auth/verify-otp` with the same phone and six-digit code as a string. Successful verification signs in an active customer or creates a customer with optional names and returns a JWT. Existing records without a verified phone need manual ownership review before access.
- Admins use POST `/api/auth/admin/login` with email and password only. Both roles use GET `/api/auth/me`.
- Codes expire after 120 seconds or five incorrect attempts. Sending a new code after the 60-second cooldown invalidates previous codes. SMS requests are limited to five per IP per 15 minutes per process.
- Set `OTP_TEST_DATABASE_URL` to a test PostgreSQL connection and run `node --test` to include the OTP integration test. It creates and removes an isolated schema and mocks Eskiz.

## Implemented baseline

48 registered business routes across eight modules and 11 Prisma models. Admin operations are distributed across modules. Route counts indicate implementation, not test coverage.

| API prefix | Routes | Current functionality |
| --- | ---: | --- |
| `/api/auth` | 4 | Admin password login, customer SMS login, JWT identity |
| `/api/users` | 6 | Profile, address CRUD and default address selection |
| `/api/categories` | 5 | Public reads, admin writes, parent link on creation, soft deletion |
| `/api/products` | 10 | Catalog, filters, variant creation and updates, admin edits, soft deletion and image operations |
| `/api/cart` | 5 | Authenticated cart, stock checks, discount pricing and quantity limits |
| `/api/orders` | 7 | Checkout, history, admin order management, status transitions and cancellation |
| `/api/inventory` | 3 | Admin listing, summary and transactional stock adjustments |
| `/api/admin` | 8 | Dashboard, catalog reads including inactive records, customer management |

### Admin module

All routes below require an active `ADMIN` account via the shared authentication and authorization middleware.

- `GET /api/admin/dashboard` supports `days` and `threshold`. Includes counts, order statistics, recent orders, SKU best sellers, top 10 products, stock alerts and paid revenue for today, week and month in Tashkent time. Revenue uses order creation dates.
- `GET /api/admin/categories`, `GET /api/admin/products` and `GET /api/admin/products/:id` include inactive records. Lists support `search`, `isActive`, `page` and `limit`.
- `GET /api/admin/customers`, `GET /api/admin/customers/:id` and `GET /api/admin/customers/:id/orders` cover search, addresses, paid non-cancelled spending and order history.
- `PATCH /api/admin/customers/:id/status` takes a boolean `isActive`. It only targets customers and preserves their records and orders.

### Business rules to preserve

- Current roles are `CUSTOMER` and `ADMIN`. Authentication rechecks account status on each request.
- On first startup set ADMIN_EMAIL and ADMIN_PASSWORD in .env to create the first admin. ADMIN_FIRST_NAME and ADMIN_LAST_NAME default to Juvaz and Admin. Optional ADMIN_PHONE uses +998 followed by nine digits. Admin phones are for contact only.
- Clear ADMIN_PASSWORD after setup to disable provisioning if all admins are later deleted. Any existing admin, including a disabled one, skips provisioning. Conflicting customer email or phone stops startup without promoting the customer.
- Category and product names/descriptions, variant names and image alt text use JSONB. Use `src/common/validators/localization.js`. Submitted translation objects require `uz`, `en` and `ru`. PATCH replaces an object. Reads return all languages. Older records can be English-only.
- Use Decimal for money. Checkout currently uses UZS, cash on delivery and zero delivery fee. Paid revenue only counts recorded paid orders. Delivery status alone does not mark an order paid.
- Carts allow up to 100 units per variant and do not reserve stock. Checkout validates address ownership, recalculates totals, deducts stock and clears the cart transactionally. Order items store localized string snapshots.
- Orders progress through PENDING, CONFIRMED, PROCESSING, SHIPPED and DELIVERED. Customers can cancel pending orders. Admins can cancel before shipping. Paid orders require refund first. Cancellation restores stock.
- Local uploads use `uploads/products/`, one image per request, 5 MB maximum, JPEG/PNG/WebP input and WebP output up to 1200 × 1200.

## Remaining work and open decisions

1. After variant management, prioritize product specifications, SEO fields and configurable bulk discounts. The specification proposes 0%, 10%, 15%, 20% and 25% starting at 1, 5, 10, 20 and 50 units. Clarify quantity grouping and discount stacking before implementation.
2. Review the need for bundles, stock movement history, Excel reports, moderated reviews, banners, contact messages, consultations and administrator management. These are candidates, not approved launch commitments.
3. Confirm refresh tokens, customer scoring, courier roles and API versioning before changing existing contracts.
4. Align frontend and backend contracts before integration. The reviewed dashboard build used mock data. Login paths, response envelopes, order actions, product volumes, translation shapes, PUT vs PATCH and multi-image uploads differed. Recheck the deployed build before making compatibility changes.
5. Known gaps include multiple primary images allowed at product creation, inconsistent integer bounds, differing inactive-stock filters and missing JSON 404 handling. A PostgreSQL driver deprecation warning appeared during checks.
6. Comprehensive automated tests, production hardening and deployment remain outstanding. Prior targeted admin checks passed with temporary records rolled back. No full end-to-end or load test has been completed.
