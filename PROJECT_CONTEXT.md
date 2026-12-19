# Juvaz backend handoff

Updated 2026-12-19. Variant galleries, customer reviews and homepage banners are implemented.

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

### Admin management

Only SUPER_ADMIN can manage dashboard accounts. POST `/api/admin/admins` takes firstName, lastName, email, password and role (SUPER_ADMIN, ADMIN or COURIER, default ADMIN). GET the same path to list accounts with optional role, search, isActive, page and limit filters.

GET, PATCH or DELETE `/api/admin/admins/:id` to view, edit or permanently delete a dashboard account. PATCH accepts any nonempty subset of the creation fields. PATCH `/api/admin/admins/:id/status` with a boolean isActive for reversible deactivation. A super admin cannot demote, deactivate or delete their own account. Customer accounts are excluded.

On existing installations, the role migration adds the enum value only. Promote the verified owner account explicitly after migration. Startup never elevates an existing account.

### SMS sign-in

- For an Eskiz test account, use `NODE_ENV=development`, `ESKIZ_TEST_MODE=true` and `SMS_MOCK=false`. Eskiz receives exactly `This is test from Eskiz`. The OTP appears in the private server console after queueing. This tests delivery only and cannot establish phone ownership. Disable ESKIZ_TEST_MODE before production.

- In local development set `NODE_ENV=development` and `SMS_MOCK=true` to print the OTP in the server terminal. Missing Eskiz credentials or sender also trigger this fallback in development. Keep development logs private. Restart after changing environment settings.
- For live delivery set `SMS_MOCK=false`, ESKIZ_EMAIL, ESKIZ_PASSWORD, ESKIZ_FROM and an approved ESKIZ_TEMPLATE containing `{code}`. ESKIZ_AUTH_URL and ESKIZ_SEND_URL optionally override the default Eskiz endpoints. Production ignores the mock flag.

- Apply migrations with `npx prisma migrate deploy --config prisma7.config.ts` and regenerate the client with `npx prisma generate --config prisma7.config.ts`.
- POST `/api/auth/send-otp` with a phone in +998XXXXXXXXX format. POST `/api/auth/verify-otp` with the same phone and six-digit code as a string. Successful verification signs in an active customer or creates a customer with optional names and returns a JWT. Existing records without a verified phone need manual ownership review before access.
- Admins and couriers use POST `/api/auth/admin/login` with email and password only. All roles use GET `/api/auth/me`.
- Codes expire after 120 seconds or five incorrect attempts. Sending a new code after the 60-second cooldown invalidates previous codes. SMS requests are limited to five per IP per 15 minutes per process.
- Set `OTP_TEST_DATABASE_URL` to a test PostgreSQL connection and run `node --test` to include the OTP integration test. It creates and removes an isolated schema and mocks Eskiz.

## Implemented baseline

76 registered business routes across ten modules and 16 Prisma models. Admin operations are distributed across modules. Route counts indicate implementation, not test coverage.

| API prefix | Routes | Current functionality |
| --- | ---: | --- |
| `/api/auth` | 6 | Dashboard password login, customer SMS login, JWT identity, refresh and logout |
| `/api/users` | 6 | Profile, address CRUD and default address selection |
| `/api/categories` | 5 | Public reads, admin writes, parent link on creation, soft deletion |
| `/api/products` | 17 | Catalog, filters, variants, product and variant galleries, reviews and soft deletion |
| `/api/banners` | 1 | Published homepage banners |
| `/api/cart` | 5 | Authenticated cart, stock checks, discount pricing and quantity limits |
| `/api/wishlist` | 5 | Customer saved products, IDs, save, remove and clear |
| `/api/orders` | 7 | Checkout, history, admin order management, status transitions and cancellation |
| `/api/inventory` | 3 | Admin listing, summary and transactional stock adjustments |
| `/api/admin` | 21 | Admin management, dashboard, catalog, customers, review removal and homepage banners |

### Storefront integration

- GET and PATCH `/api/users/me` require a bearer token. Show fullName or fall back to phone. Use isPhoneVerified for the badge and cartItemCount for the sum of quantities. Derive the avatar initial on the client. Phone and verification status are read-only.
- On form save send fullName (first word becomes firstName, remaining words become lastName), optional customer email, gender (MALE or FEMALE), address, latitude and longitude. Existing clients may still send separate firstName and lastName. Omitted fields stay unchanged. Clear optional fields with null. Send both coordinates together or clear both. The browser requests location permission on demand and supplies the address text if available. Profile location does not replace structured checkout addresses.
- Catalog, wishlist and cart buttons use the existing storefront routes.

### Session lifecycle

- Dashboard login and successful OTP verification return `token`, `refreshToken` and `refreshExpiresAt`. Use only `token` as the bearer JWT. Its lifetime follows JWT_EXPIRES_IN (default 15m). Sessions expire 30 days after login, even after repeated refreshes. Tokens issued before this migration lack a session ID and require a fresh login.
- On access expiry POST `/api/auth/refresh` with JSON `{"refreshToken":"<current value>"}`. Only one request can use a refresh token. Share a single in-flight refresh across requests, replace both tokens together, then retry the original request once. If refresh returns 401, clear the session and sign in again.
- POST `/api/auth/logout` with the latest refresh token in the same JSON format. Discard both tokens and cached account data. Logout revokes all access tokens for that session only. Disabling an account or changing dashboard credentials or roles revokes its sessions on every device.

- Customers use GET `/api/wishlist/ids` for saved product IDs and GET `/api/wishlist?page=1&limit=20` for product details with savedAt, newest first. PUT or DELETE `/api/wishlist/:productId` saves or removes a product without a request body. Duplicate saves keep the original timestamp. Inactive products and products in inactive categories stay hidden until reactivated. DELETE `/api/wishlist` clears all saved items for the current customer, including hidden items. Saving does not reserve stock.

- Product responses include `variants[].images` sorted by primary status, position and ID. Use `product.images` as a fallback for variants without photos. Admins can supply an images array with absolute URLs at variant creation or POST multipart field `image` to `/api/products/:id/variants/:variantId/images`. Append `/:imageId` for PATCH (alt, position, isPrimary) or DELETE. Marking one image primary clears the previous primary in that variant only.
- GET `/api/products/:slug/reviews` accepts page and limit. Public catalog and product details include reviewCount and averageRating (null when unrated). A customer can POST one review per active product with an integer rating from 1 to 5 and an optional comment up to 2000 characters. Reviews appear immediately. The author can PATCH or DELETE `/api/products/:slug/reviews/:reviewId`. Admins can GET `/api/admin/reviews` with optional productId, page and limit, or DELETE `/api/admin/reviews/:id`.
- GET `/api/banners` returns active banners with images, sorted by ascending position then ID. GET `/api/admin/banners` includes drafts. POST to the admin collection with a localized title and optional subtitle, buttonText, link, imageUrl, position and isActive. Text fields use uz, en and ru. A link may be an HTTP(S) URL or a site path. For local images PUT multipart field `image` to `/api/admin/banners/:id/image`. PATCH `/api/admin/banners/:id` with `{"isActive":true}` to publish, or change the position or content. DELETE the same path to remove it.

### Admin module

An active `ADMIN` or `SUPER_ADMIN` can use the dashboard, catalog and customer routes.

- `GET /api/admin/dashboard` supports `days` and `threshold`. Includes counts, order statistics, recent orders, SKU best sellers, top 10 products, stock alerts and paid revenue for today, week and month in Tashkent time. Revenue uses order creation dates.
- `GET /api/admin/categories`, `GET /api/admin/products` and `GET /api/admin/products/:id` include inactive records. Lists support `search`, `isActive`, `page` and `limit`.
- `GET /api/admin/customers`, `GET /api/admin/customers/:id` and `GET /api/admin/customers/:id/orders` cover search, addresses, paid non-cancelled spending and order history.
- `PATCH /api/admin/customers/:id/status` takes a boolean `isActive`. It only targets customers and preserves their records and orders.

### Business rules to preserve

- Current roles are `CUSTOMER`, `COURIER`, `ADMIN` and `SUPER_ADMIN`. Authentication rechecks account status on each request. COURIER can read all orders through GET `/api/orders/admin` and GET `/api/orders/admin/:id`. Responses omit customerEmail and userId. Show only the Orders section in the courier dashboard. Couriers cannot change order status or access other dashboard sections.
- On first startup set ADMIN_EMAIL and ADMIN_PASSWORD in .env to create the first SUPER_ADMIN. ADMIN_FIRST_NAME and ADMIN_LAST_NAME default to Juvaz and Admin. Optional ADMIN_PHONE uses +998 followed by nine digits. Admin phones are for contact only.
- Clear ADMIN_PASSWORD after setup to disable provisioning if all admins are later deleted. Any existing admin, including a disabled one, skips provisioning. Conflicting customer email or phone stops startup without promoting the customer.
- Category and product names/descriptions, variant names and image alt text use JSONB. Use `src/common/validators/localization.js`. Submitted translation objects require `uz`, `en` and `ru`. PATCH replaces an object. Reads return all languages. Older records can be English-only.
- Use Decimal for money. Checkout currently uses UZS, cash on delivery and zero delivery fee. Paid revenue only counts recorded paid orders. Delivery status alone does not mark an order paid.
- Carts allow up to 100 units per variant and do not reserve stock. Checkout validates address ownership, recalculates totals, deducts stock and clears the cart transactionally. Order items store localized string snapshots.
- Orders progress through PENDING, CONFIRMED, PROCESSING, SHIPPED and DELIVERED. Customers can cancel pending orders. Admins can cancel before shipping. Paid orders require refund first. Cancellation restores stock.
- Local uploads use uploads/products, uploads/variants and uploads/banners. Send one JPEG, PNG or WebP up to 5 MB per request. The server stores WebP files up to 1200 x 1200 for product and variant images or 2400 x 1200 for banners.

## Remaining work and open decisions

1. After variant management, prioritize product specifications, SEO fields and configurable bulk discounts. The specification proposes 0%, 10%, 15%, 20% and 25% starting at 1, 5, 10, 20 and 50 units. Clarify quantity grouping and discount stacking before implementation.
2. Review the need for bundles, stock movement history, Excel reports, contact messages and consultations.
3. Confirm customer scoring and API versioning before changing existing contracts.
4. Align frontend and backend contracts before integration. The reviewed dashboard build used mock data. Login paths, response envelopes, order actions, product volumes, translation shapes, PUT vs PATCH and multi-image uploads differed. Recheck the deployed build before making compatibility changes.
5. Known gaps include multiple primary images allowed at product creation, inconsistent integer bounds, differing inactive-stock filters and missing JSON 404 handling. A PostgreSQL driver deprecation warning appeared during checks.
6. Comprehensive automated tests, production hardening and deployment remain outstanding. Prior targeted admin checks passed with temporary records rolled back. No full end-to-end or load test has been completed.
