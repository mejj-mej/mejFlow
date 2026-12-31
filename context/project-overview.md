# Project overview

_Last verified: 2026-11-21 (handoff audit). Source: [audit-2026-11-21.md](audit-2026-11-21.md)._

## What FinFlow is

**Display name: mejFlow** (owner decision 2026-12-06). The app shows "mejFlow" with **no logo mark** for now: sign-in card, sidebar, footer, browser tab and the CSV export file name (`mejflow-transactions.csv`). "FinFlow" remains the project or codename in the repo (`mejj-mej/finflow`), the docs, and internal identifiers such as the `finflow-receipts` bucket, `finflow_warranty_timestamps` and the `__finflowTest` test hook. Don't rename those: the bucket holds existing files.

A personal-finance web app and **portfolio project**. It demonstrates frontend work, Supabase backend integration, database design, authentication, UI/UX, responsive design, security-conscious engineering and AI-assisted development. It should be treated as an evolving portfolio app, not an enterprise banking product, but data ownership and security still matter.

Currency is PHP (Philippine pesos, `en-PH` formatting). Development moved from OpenAI Codex to Claude Code in November 2026.

## Product decisions already made (keep these)

- Every receipt is reviewed by hand before it is saved. **No AI extraction is active.** Category suggestions come from keyword rules and past choices, not AI.
- mejFlow is for **every bank and e-wallet**, not one in particular (owner, 2026-12-31: "BDO is just an example"). Never name or assume a single bank in features, wording, defaults or branch names.
- Banks and e-wallets are read only from text the owner pastes. Never ask for a bank login. Card, account and reference numbers and one-time PINs are dropped before anything is shown or saved.
- Nothing is saved from a note or bank text until the owner sees it and presses Save, and each of those saves can be undone.
- Moving your own money (cash in, card payment, savings) is not spending, so those lines start unticked. They are still noted in the browser to keep each account's balance right.
- Lending and borrowing are not spending or income. They are kept as a separate utang list and only change account balances.
- Receipts are private: per-user Storage folders, random file names, and 60-second signed URLs for viewing.
- Warranties belong to a receipt. One receipt can have several products. Deleting a receipt deletes its warranties; deleting a warranty never touches the receipt or transaction.
- Income means money actually received (net pay). Transfers between your own accounts aren't income, and unpaid invoices aren't income.
- Expense and income categories are separate lists. Legacy categories are kept when an old record is edited.
- Future AI work goes only through an authenticated backend function, and the user must confirm every draft (see `SECURITY.md`).

## Feature status

| Feature | Status | Notes |
|---|---|---|
| Dashboard metrics | Complete in code; live unverified | Budgets are set per category in **Edit budget** (`src/Budgets.jsx`). |
| Quick notes | Complete in code; live unverified | English and Filipino notes become transactions. Word rules plus your own history, not AI. |
| Account activity | Complete in code; **not tried with real bank text** | Any bank or e-wallet: 17 recognised by name, "Other bank" for the rest. Reads pasted alerts, copied rows, statement text or CSV. There is no connection to any bank. |
| Main account | Complete in code; live unverified | The user picks it; used when a note or line names no account. Kept in one browser. |
| Balance check | Complete in code; live unverified | Finds unrecorded spending from the difference between two balances, separately for each account. |
| Can I afford…? | Complete in code; live unverified | Asked in the note box. Uses balance checks, monthly bills, utang, payday and budgets. A sum, not financial advice. |
| Utang list | Complete in code; live unverified | Who owes whom, from notes. Never spending or income. Kept in one browser. |
| Weekly recap | Complete in code; live unverified | The last 7 days in plain words, next to the 7 before. |
| Charts | Partially complete | Daily spending and category bars. No multi-month trend. |
| Transactions CRUD, filters, CSV | Complete in code; live unverified | |
| Receipts upload, view, delete | Complete in code; live unverified | |
| Warranty Tracker | Complete in code; live unverified | Migration recorded as applied; not confirmed live. |
| Auth sign in / up / out | Partially complete | Sign-up enforces the Supabase policy (min 10 + lowercase, uppercase, digit) with a live hint (`src/password.js`). No password reset, change password or account deletion. Leaked-password protection is an accepted limitation (Pro-only). |
| Account-switch safety | Complete | Account scope + remount; unit tested. |
| Supabase integration | Complete; live authenticated tests pending | Project active. All 3 migrations in the repo and identical to live. RLS, policies, Storage and least-privilege grants verified 2026-11-21. |
| Design system | Mostly complete | Token gaps are listed in ui-context.md. |
| Responsive layout | Complete (per isolated browser scripts) | |
| Testing | Partially complete | No lint, no type check, no live end-to-end test. |
| Documentation | Partially complete | Local README is behind the remote; SECURITY.md names the old repo. |

## Explicitly not implemented yet

AI OCR or extraction, AI categorization, warranty reminders and notifications, bank connections, income-document processing, deployment, monitoring.
