# Juvaz backend handoff

Updated 2026-12-17. The last verified commit was `646d687` (admin panel was updated). The admin module is committed. The working tree was clean before this document was added.

## Where to resume

Focus on the **admin API first**. The next recommended task is independent product variant management. Verify the current routes and Git status before editing. Work one task at a time.

- Add admin-only `POST /api/products/:id/variants` and `PATCH /api/products/:id/variants/:variantId` in the existing products module. Both routes were absent at the last check.
- Reuse `variantSchema` and `updateVariantSchema` in `src/modules/products/product.validation.js`. Currently variants can only be created with a product. Inventory adjustments already exist.
- Scope updates to the parent product. Validate the resulting price and discount together, including partial updates and clearing a discount. Keep SKU uniqueness, integer stock bounds, multilingual names and activation status. Preserve historical order snapshots.
- Check authorization, mismatched product IDs, duplicate SKUs, invalid discounts and successful updates. Keep user-facing reports brief and list changed files and issues.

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
- Environment keys include `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN` and `PORT`. Keep actual values in the local ignored environment file. The example file was empty at review.

## Implemented baseline

45 registered business routes across eight modules and 10 Prisma models. Admin operations are distributed across modules. Route counts indicate implementation, not test coverage.

| API prefix | Routes | Current functionality |
| --- | ---: | --- |
| `/api/auth` | 3 | Email/password registration and login, JWT identity, active account checks |
| `/api/users` | 6 | Profile, address CRUD and default address selection |
| `/api/categories` | 5 | Public reads, admin writes, parent link on creation, soft deletion |
| `/api/products` | 8 | Catalog, filters, nested variants on creation, admin edits, soft deletion and image operations |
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
- Category and product names/descriptions, variant names and image alt text use JSONB. Use `src/common/validators/localization.js`. Submitted translation objects require `uz`, `en` and `ru`. PATCH replaces an object. Reads return all languages. Older records can be English-only.
- Use Decimal for money. Checkout currently uses UZS, cash on delivery and zero delivery fee. Paid revenue only counts recorded paid orders. Delivery status alone does not mark an order paid.
- Carts allow up to 100 units per variant and do not reserve stock. Checkout validates address ownership, recalculates totals, deducts stock and clears the cart transactionally. Order items store localized string snapshots.
- Orders progress through PENDING, CONFIRMED, PROCESSING, SHIPPED and DELIVERED. Customers can cancel pending orders. Admins can cancel before shipping. Paid orders require refund first. Cancellation restores stock.
- Local uploads use `uploads/products/`, one image per request, 5 MB maximum, JPEG/PNG/WebP input and WebP output up to 1200 × 1200.

## Remaining work and open decisions

1. After variant management, prioritize product specifications, SEO fields and configurable bulk discounts. The specification proposes 0%, 10%, 15%, 20% and 25% starting at 1, 5, 10, 20 and 50 units. Clarify quantity grouping and discount stacking before implementation.
2. Review the need for bundles, stock movement history, Excel reports, moderated reviews, banners, contact messages, consultations and administrator management. These are candidates, not approved launch commitments.
3. Confirm phone OTP, refresh tokens, customer scoring, courier roles and API versioning before changing existing contracts.
4. Align frontend and backend contracts before integration. The reviewed dashboard build used mock data. Login paths, response envelopes, order actions, product volumes, translation shapes, PUT vs PATCH and multi-image uploads differed. Recheck the deployed build before making compatibility changes.
5. Known gaps include multiple primary images allowed at product creation, inconsistent integer bounds, differing inactive-stock filters, missing JSON 404 handling and an empty environment template. A PostgreSQL driver deprecation warning appeared during checks.
6. Swagger/OpenAPI, comprehensive automated tests, production hardening and deployment remain outstanding. Prior targeted admin checks passed with temporary records rolled back. No full end-to-end or load test has been completed.
