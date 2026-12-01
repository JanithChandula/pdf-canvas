# SidePDF payments on the shared Supabase project

SidePDF uses the existing JotLayer Google login in `auth.users`. Its paid access belongs to SidePDF and is recorded in the existing Supabase project, `yolcsrlipcjqhxvjbakn`. The extension needs only its publishable key and the signed-in user's session. Paddle supplies the webhook signing secret. There are no SidePDF licence keys to generate.

## 1. Run the database migration

Open **Supabase → SQL Editor** in the existing project and run the complete [SidePDF access migration](migrations/202611280001_sidepdf_access.sql) once. The migration is transactional and rerunnable. It reuses the six-column purchases table shown in the dashboard, preserves its rows and adds a Paddle event timestamp and indexes. A unique transaction ID is required. If an existing table contains duplicate transaction IDs, reconcile those records before rerunning the migration.

The migration creates or updates these tables in the `public` schema.

- **`sidepdf_checkouts`** binds a Paddle checkout transaction to the authenticated user and selected plan before the website opens checkout. This also establishes ownership for subscription renewals.
- **`sidepdf_purchases`** stores the confirmed transaction, user, plan, paid-through date, revocation flag and update timestamps. Each paid renewal has its own row. A lifetime purchase has a null paid-through date.
- **`sidepdf_events`** records processed Paddle event IDs so repeated webhook deliveries cannot grant a purchase twice.

It also installs two Postgres functions.

- **`sidepdf_record_purchase(text, text, jsonb)`** is called by the webhook using the server role. It matches the transaction to the recorded owner and applies the event and purchase in one transaction.
- **`sidepdf_my_access()`** returns `pro`, `plan` and `valid_until` for the calling user. It uses `auth.uid()` internally. It accepts no user ID and gives browser clients no direct table access. Existing unrevoked lifetime purchases and unexpired monthly or annual purchases qualify immediately.

The public schema must be exposed through the project's Supabase Data API. Supabase automatically serves the authenticated polling endpoint at `POST /rest/v1/rpc/sidepdf_my_access`. The extension sends the user JWT, publishable key and an empty JSON object. No polling Edge Function, scheduled database job, profile table or separate database is required. [Supabase database functions](https://supabase.com/docs/guides/database/functions)

## 2. Configure the two Edge Functions

Use [.env.example](.env.example) as the template for a private secrets file. The functions read these settings from the Supabase server environment.

- `SIDEPDF_PADDLE_ENVIRONMENT` is `production` or `sandbox`.
- `SIDEPDF_PADDLE_API_KEY` needs Paddle permission to read and write transactions, read subscriptions and read adjustments.
- `SIDEPDF_PADDLE_WEBHOOK_SECRET` is the signing secret for the SidePDF notification destination in step 3.
- `SIDEPDF_MONTHLY_PRICE_ID`, `SIDEPDF_ANNUAL_PRICE_ID` and `SIDEPDF_LIFETIME_PRICE_ID` must match the prices displayed on the website and belong to the same Paddle environment. The website's current production defaults are listed below. Confirm them in your Paddle catalog before enabling sales.
- `SIDEPDF_ALLOWED_ORIGINS` defaults to `https://jotlayer.com`. The normal extension checkout is sent by its background worker using its Supabase host permission.
- Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the functions. The service role and Paddle secrets belong only on the server.

```dotenv
SIDEPDF_MONTHLY_PRICE_ID=pri_01m4je0tyzcp1jahxr26p7s6qg
SIDEPDF_ANNUAL_PRICE_ID=pri_01m4je30cqtmgsgpsrmpbvmzyd
SIDEPDF_LIFETIME_PRICE_ID=pri_01m4je427tdrymax9f8jycxvf3
```

From the extension repository, using a Supabase CLI signed into the project, run the following after completing the secret values.

```sh
supabase secrets set --env-file /absolute/private/path/sidepdf.env --project-ref yolcsrlipcjqhxvjbakn
supabase functions deploy sidepdf-checkout --project-ref yolcsrlipcjqhxvjbakn
supabase functions deploy sidepdf-webhook --project-ref yolcsrlipcjqhxvjbakn
```

The included [function configuration](config.toml) turns off gateway JWT verification for these two routes. The checkout function verifies the caller's access token with Supabase Auth. The webhook verifies Paddle's signature on the raw request. Both import the shared server code under `functions/_shared`.

## 3. Connect Paddle

1. In Paddle, confirm the checkout domain is approved and a default payment link is configured. The website opens the transaction with Paddle.js. A shared Paddle account can keep its existing approved default link. [Paddle default payment link](https://developer.paddle.com/build/transactions/default-payment-link/)
2. Create **one SidePDF notification destination** for `https://yolcsrlipcjqhxvjbakn.supabase.co/functions/v1/sidepdf-webhook`. Subscribe to `transaction.completed`, `adjustment.created` and `adjustment.updated`. Use this destination's secret for the setting in step 2. [Paddle webhook signatures](https://developer.paddle.com/webhooks/signature-verification)
3. Keep the JotLayer webhook scoped to its own products. In a shared Paddle account, both destinations can receive the same event types. SidePDF uses an exact price allowlist, a recorded checkout, and the metadata fields `app: sidepdf` and `sidepdf_user_id`. If another handler grants benefits for any purchase, narrow its routing before enabling SidePDF sales.

Paid renewals extend access through the billed period. A cancellation or failed renewal adds no new paid period. The current refund policy revokes the affected transaction on an approved refund, including a partial refund, or a chargeback. A reversed chargeback can restore it. Other valid purchases for the same account still count.

## 4. Connect Google sign-in and release both clients

In **Supabase → Authentication → URL Configuration**, add the exact redirect URL for each supported extension build. In the extension service-worker console, `chrome.identity.getRedirectURL('supabase')` returns the correct value for that installation. For Chrome store ID `hjkcjckbfhnmanmlepghgpgcnnnblofl` it is `https://hjkcjckbfhnmanmlepghgpgcnnnblofl.chromiumapp.org/supabase`. Check Edge and unpacked builds separately. The existing Google OAuth provider uses `https://yolcsrlipcjqhxvjbakn.supabase.co/auth/v1/callback`.

Release the pricing page and the extension together. The JotLayer website's `/sidepdf/pricing` buttons call its `lib/sidepdf-payments.mjs` adapter. The extension repository also contains [the adapter](../integrations/sidepdf-payments.mjs). The extension build must include the new pricing-page content script, background worker and alarms permission.

1. Choosing **Upgrade to Pro** opens Google sign-in if needed, then opens the pricing page with the user ID and browser, feature and placement attribution.
2. Choosing a plan asks the signed-in extension to create a transaction. The account on the pricing URL must match the extension. The Edge Function obtains the owner from Supabase Auth, validates the price, records the checkout and attaches the attribution to Paddle custom data. The site gets a transaction ID and opens the Paddle overlay. It never receives an extension login token.
3. The signed webhook reconciles the completed payment and updates the database. A checkout return, pricing URL or client success event cannot grant Pro on its own.
4. While a purchase is pending, the extension checks at 30-second intervals for up to 10 minutes while the browser runs. It can resume across worker restarts. Returning to the editor or a supported video can also trigger a check. If the first window has ended, a return within 24 hours starts one final two-minute window for a delayed webhook. **Settings → Account → Refresh Pro access** checks immediately.
5. In ordinary use the last result is cached in the account's local IndexedDB record and rechecked once per day, with a check at the paid-through boundary for renewals. Offline access lasts up to 48 hours from the last successful check and ends sooner if a subscription's paid period expires. Signing out clears access on this installation.

## Check before going live

Test with sandbox prices, token, server key and webhook destination against a separate test Supabase project. Point the test extension at that project. If using a separate pricing host in staging, update the pricing URL and bridge origin/manifest match in the test build too.

- Start signed out. Choose an upgrade, sign in, select each plan in turn and confirm its price and billing period in Paddle. A pending or abandoned checkout should produce only a checkout row.
- Complete a sandbox payment. In the Paddle notification log confirm a successful delivery, then check the event and purchase rows in Supabase. The purchasing account should become Pro during the next polling interval. A second account should remain Free.
- Exercise a paid renewal, expiry, refund and repeated notification. Check the paid-through date for a subscription and a null date for lifetime.
- Existing valid rows in `sidepdf_purchases` work automatically. If the old website took payments before a webhook was installed, reconcile those Paddle transactions and their account ownership separately.

The production rollout consists of applying the SQL, setting the secrets, deploying the two functions, enabling the notification destination, deploying the pricing page and distributing the updated extension.

## Retire daily usage reporting

If you ran the earlier daily usage migration in Supabase, run the
[retirement migration](migrations/202611300002_sidepdf_disable_daily_usage.sql)
in SQL Editor. It closes the reporting endpoint and preserves existing rows.
