# Architecture

_Last verified: 2026-11-21 from source code and read-only live database checks (schema, RLS, grants, Storage, migrations)._

## Stack

React 19.3 · Vite 7.3 · @supabase/supabase-js 2.118 · plain JavaScript (ESM, `.js`/`.jsx`) · plain CSS · node:test. Developed on Node 24. No router, no state library, no UI library.

## Runtime flow

```
index.html → src/main.jsx
  App: configured? (supabase.js requires an sb_publishable_ key) → getSession + onAuthStateChange
    each new identity → createAccountScope(userId) (account-scope.js); the old scope is invalidated synchronously
    no session → AuthScreen
    session    → <AccountApp key={scope.id}>  (remounts when the account changes)
        loadAccount() (data.js): paginated reads (500 rows per page) of transactions, receipts, monthly_budgets
        useWarranties() → warranty-data.js: warranties loaded independently
        useNotes(): memory (learned from history), unexplained bank lines, waiting notes, balance checks, own transfers, utang
        Tabs (useState): Dashboard · Transactions · Accounts · Receipts · Warranties · Settings (menu), plus Add Transaction · Scan Receipt · Budgets
```

## Module map

| File | Role |
|---|---|
| `src/main.jsx` | App, AuthScreen, AccountApp: all views and handlers inline (~100 very long lines) |
| `src/supabase.js` | Client, created only when a publishable key is present |
| `src/account-scope.js` | Account scope that can be invalidated, so late responses after a switch are discarded |
| `src/data.js` | Transactions, receipts and budget reads; Storage upload, signed URLs, delete |
| `src/transactions.js` | Pure logic: categories, `cents()`, `payload()`, filters, `summarize()`, keyword suggestions |
| `src/warranties.js` | Pure logic: calendar math, status, validation, filtering, delete warning text |
| `src/warranty-data.js` | Warranty CRUD, count, and `attach()` read-back retry (client passed in for tests) |
| `src/useWarranties.js` | Warranty loading hook with request versioning |
| `src/Warranties.jsx`, `src/WarrantyForm.jsx` | Warranty page, editor, reusable fields |
| `src/TransactionForm.jsx`, `src/Icon.jsx` | Shared form; inline SVG icons |
| `src/note-parser.js` | Pure: a typed note → drafts (label, amount, date, payment, category) |
| `src/category-words.js`, `src/memory.js` | Pure: keyword list; habits, shops and usual prices learned from saved transactions |
| `src/accounts.js` | Pure: the supported banks and e-wallets, which one a message or transaction belongs to. **Add a new bank here** (one line). No bank is a default: use `ANY_ACCOUNT` when none is known. |
| `src/bank-parser.js` | Pure: pasted bank text or CSV → lines with their account, with private numbers removed |
| `src/matching.js` | Pure: pairs notes with bank lines of the same account, finds repeats and both ends of own transfers, builds import rows |
| `src/balance.js`, `src/insights.js`, `src/dates.js`, `src/format.js` | Pure: balance check, dashboard sums, calendar math, peso formatting |
| `src/debts.js` | Pure: reads utang notes, totals per person, and which entries changed an account's balance |
| `src/afford.js` | Pure: "can I afford…" questions and the sum behind the answer |
| `src/note-store.js` | Main account, waiting notes, last balance check per bank account, own transfers and utang in localStorage, one key per user |
| `src/useNotes.js` | Every save for the features above. Changes run first, then new rows in one insert, then removals; a failure puts earlier steps back |
| `src/Dashboard.jsx`, `QuickNote.jsx`, `NoteQueue.jsx`, `BankImport.jsx`, `BalanceCheck.jsx`, `Budgets.jsx`, `DailyChart.jsx`, `AffordAnswer.jsx`, `DebtPanel.jsx`, `WeeklyRecap.jsx` | The screens for the above; styles in `src/notes.css`. BankImport, Budgets and Warranties are lazy-loaded (`pages` in main.jsx) |
| `src/MainAccount.jsx` | The main account picker, used in the note box (until one is picked) and on Accounts |
| `src/PageGuard.jsx` | Error boundary around the page area, so one failed page doesn't blank the app |
| `src/password.js` | Sign-up password rule mirroring the Supabase Auth policy (min 10, lower/upper/digit). Keep in sync with the dashboard. |
| `src/auth-flow.js` | Pure auth helpers: sign-up outcome (session vs check-email), rate-limit detection, plain-language error mapping, resend cooldown (60 s) |
| `scripts/public-env.mjs` | Runs before Vite: allows only the 2 VITE_ variables, rejects secret or JWT shapes |
| `scripts/verify-*.mjs`, `scripts/fixtures/supabase-ui.js` | Isolated database (PGlite) and Edge-browser verifiers with a fake Supabase |

## How bank lines are stored

No schema change was needed. An imported line is a `transactions` row with `source = 'import'`, the cleaned bank text in `merchant`, your words in `description`, and your note in `notes`. `notes` empty and category Other means it still needs a note. `payment_method` holds the account (`BDO`, `GCash`…); a transaction without one counts toward the main account. Repeats are found by same account, amount, type, bank text and date.

Transfers between your own accounts are **not** transactions. Both ends are kept in localStorage as `moves`, only so each account's expected balance stays right. Two lines are one transfer when the same amount leaves one account and reaches another within a day and both texts sound like a transfer. If the first end was already saved as spending or income, saving the second end removes that transaction (the review says so first, and Undo puts it back with the same id).

## The main account

mejFlow works with any bank, so none is built in as the default. The user picks a main account (`main` in localStorage; `ANY_ACCOUNT` until then). It is used for notes that name no account, for pasted lines that name none, and for saved transactions without an account when working out a balance.

Until one is picked: a note without an account is saved with `payment_method` empty and can take its amount from any account's line; pasted lines that name no account can't be saved until the user says where they're from; and unnamed transactions change no balance. A balance check keeps their total in `unnamed`, so picking or changing the main account later still gives the right expected balance. A browser with a BDO check from before this existed keeps BDO as its main account.

## How utang is stored

Utang is **not** a transaction. Each entry is kept in localStorage as `debts`: person, direction (`out` = they owe you more), amount in cents, date, `payment` and an optional `raw` bank line. A person's total is the sum of their entries. An entry with a `payment` moved money, so `debtMoves()` adds it to that account's expected balance; `payment: null` ("Ana owes me 200") moved nothing. A repayment is only recognised for someone already on the list, in the right direction, so "office paid me back 300" stays income. When a bank line turns out to be utang, its transaction is removed and the entry keeps the bank text, so pasting it again is recognised.

## Database (Supabase project ref `syvvocztwlvdiyzgwtxq`, ap-southeast-1, Postgres 17)

| Object | In repo? | Notes |
|---|---|---|
| `transactions` | Yes, `20261028053938_finflow_secure_finance_foundation.sql` | user_id, transaction_date, description, merchant, amount, kind, category, notes, payment_method, source, created_at |
| `receipts` | Yes (base migration) | user_id, transaction_id → transactions, storage_path, merchant, receipt_date, total, suggested_category, extraction_status |
| `monthly_budgets` | Yes (base migration) | user_id, month, category, amount. Only read by the app. |
| `warranties` | Yes, `supabase/migrations/20261104171802_add_warranty_tracker.sql` | Generated `expiration_date`; RLS checks owner **and** receipt owner; column-level grants; TRUNCATE and anon revoked; cascades from receipts and users |
| Storage `finflow-receipts` | Yes (base migration: bucket insert + 3 policies) | Private, 10 MB, JPEG/PNG/WEBP/PDF. Policies key on the first path segment = auth.uid() (per the Codex audit). |

**Migrations (both in the repo and applied live, order matters):**
1. `20261028053938_finflow_secure_finance_foundation.sql`: pgcrypto, the 3 base tables, indexes, 12 RLS policies, anon revoke + CRUD grant, the receipt bucket and 3 Storage policies. Retrieved read-only 2026-11-21; the body is byte-identical to the stored live statement (md5 `a547535a…`). No drift from the live schema. **Never edit it; add new migrations.**
2. `20261104171802_add_warranty_tracker.sql`: depends on `receipts` from #1. No objects overlap.
3. `20261121080550_revoke_unneeded_client_privileges.sql`: revokes TRUNCATE/TRIGGER/REFERENCES on the 3 base tables from `authenticated` (applied 2026-11-21, Step 2).

The base migration only grants `select, insert, update, delete`. The extra TRUNCATE/TRIGGER/REFERENCES came from **Supabase's default privileges** on the `public` schema and were removed by #3. **Those default privileges still apply to any future table**, so every new-table migration must `revoke all ... from anon, authenticated` and then grant only what it needs (as the warranty migration does).

**Client grants now (verified live 2026-11-21):** `authenticated` has `DELETE, INSERT, SELECT, UPDATE` on transactions, receipts and monthly_budgets; `DELETE, SELECT` + column-level INSERT/UPDATE on warranties. `anon` has nothing. `service_role` (server-only, bypasses RLS) keeps Supabase defaults; it's intentionally untouched.

**Verified live 2026-11-21:**
- `receipts.receipt_tx_own`: `(transaction_id, user_id) → transactions(id, user_id) ON DELETE SET NULL (transaction_id)`. Receipts survive deleting their transaction and can't point at another user's transaction. It has no covering index (INFO advisor).
- All `user_id` FKs → `auth.users ON DELETE CASCADE`.
- Amounts `numeric(12,2)`; transactions and receipts `> 0`, budgets `>= 0`. `currency = 'PHP'`. `monthly_budgets.month` must be the 1st of a month.
- `receipts.receipt_path_own`: storage_path must start with `user_id`. `extraction_status` ∈ pending, review, verified, failed.
- Storage has INSERT/SELECT/DELETE policies only (no UPDATE, so objects can't be overwritten or moved).
- No SECURITY DEFINER functions or views in `public`.

## Security model

- The browser holds only the publishable key. **RLS and Storage policies enforce authorization.** Frontend `.eq('user_id')` filters are for correctness only.
- Sessions persist in `localStorage` via supabase-js.
- Multi-step writes (transaction → upload → receipt row → warranties) are **not atomic**. There is a retry for saved-expense and saved-receipt states; orphans are possible after a reload.
- Receipt delete removes the Storage file before the database row (see the debt list in progress-tracker.md).

## Open security items (status as of 2026-11-21)

| Severity | Item | Status |
|---|---|---|
| Resolved | Project paused | Restored 2026-11-21 |
| Resolved | `authenticated` had TRUNCATE/TRIGGER/REFERENCES on the 3 original tables | Revoked 2026-11-21 (migration `20261121080550`), verified live |
| Accepted | Leaked-password protection disabled | **Accepted limitation, not resolved** (Pro-only; project stays on Free). Mitigated by the Supabase policy of min 10 + lower/upper/digit, mirrored in `src/password.js`. |
| Resolved | Base schema and policies not version-controlled | Base migration saved to repo 2026-11-21 |
| Low | No password reset; sessions persist on shared devices | Verified in code |
| Resolved | Account-switch race on delayed mutations | Verified in code and tests |
| Info | No secrets in Git history; 0 npm vulnerabilities | Verified |
