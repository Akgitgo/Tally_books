# Money module — developer guide

Code: `src/lib/money/` · Decision: **D-027** (owner-approved M1–M13; M7 = BigInt minor units) · Principle: D-007.

`Money` is an **exact INR amount with exactly two decimal places**. It is the only way application code may hold a monetary value. A JavaScript `number` must never carry money (the lint rule `khata/no-float-money` is a net; the `Money` type is the real protection).

## Rules in one table

| Rule | Behaviour |
|---|---|
| Currency | INR only (M1). No currency field; the company owns the currency. |
| Scale | Exactly 2 decimals (paise). Input may have 1 or 2; output always has 2: `"10.50"`, `"0.00"`. |
| Input grammar | `^-?(0\|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$` — **no** `+`, spaces, separators (`1,234`), exponent (`1e3`), hex/binary, `.5`, `5.`, leading zeros, non-ASCII digits. Max input length 64. |
| Too many decimals | **Rejected** (`TOO_MANY_DECIMALS`), including trailing zeros (`10.500`). Money never rounds. |
| Negative zero | Rejected (`NEGATIVE_ZERO`): `-0`, `-0.0`, `-0.00`. |
| Range | ±9,999,999,999,999,999.99 (`NUMERIC(18,2)`). Out of range → `OUT_OF_RANGE`. Never wraps, saturates or rounds. `Money.sum` checks only the final total. |
| Construction | Only `Money.parse` / `Money.tryParse` / `Money.ZERO` / arithmetic. There is no `fromNumber`. `new Money(...)` throws at runtime. |
| Coercion | `valueOf`, `+m`, `m + 1`, `m < n`, `Number(m)` all **throw** (`COERCION_FORBIDDEN`). `` `${m}` `` and `String(m)` work. |
| Serialisation | Canonical string only. `toJSON()` = `toString()`. Trailing zeros survive JSON. |
| Errors | `MoneyError` with a `code`; messages are constant and **never echo the input**. |

## API

```ts
import { Money, MoneyError, formatInr } from "@/lib/money";

const a = Money.parse("1234.50");              // throws MoneyError on bad input
const r = Money.tryParse(userText);            // { ok: true, value } | { ok: false, error }
a.add(b); a.sub(b); a.neg(); a.abs();           // exact, immutable, range-checked
a.cmp(b); a.eq(b); a.lt(b); a.lte(b); a.gt(b); a.gte(b);
a.sign(); a.isZero(); a.isPositive(); a.isNegative();
Money.sum([a, b, c]);                           // empty sum = 0.00
list.sort(Money.compare);
a.toString();                                   // "1234.50"
formatInr(a);                                   // "1,234.50"   formatInr(a, { symbol: true }) -> "₹1,234.50"
```

## Deliberately NOT in the module (D-027 M11)

Multiplication, division, percentages, allocation/splitting, rounding, tax and currency conversion do **not exist**, and a test fails if one is added. Each produces more than two decimals or forces a remainder decision, which is an accounting policy (line- vs invoice-level rounding, round-off ledger, rounding mode, GST rules) that the owner/CA must approve (open question **Q-006b**). Until then no computed amount can become `Money`. When the policy is approved, one explicit function (for example `Money.fromRounded(...)`) will be the only airlock, with the policy's test cases.

## Display (M9)

`formatInr` formats the canonical **string** with `Intl.NumberFormat("en-IN")` (lakh/crore grouping). Intl is exact for decimal strings but **corrupts** the same value if you pass a JavaScript number (verified: `9999999999999999.99` printed as `10,00,00,00,00,00,00,000.00`). Display rounding such as "₹12.3 L" is an open decision and is not provided.

## Database and API boundaries (for the database task)

- Pass amounts to PostgreSQL as **text parameters** cast to `numeric`; read them back as text and `Money.parse` them. Never go through a JavaScript number.
- **PostgreSQL facts — now DEMONSTRATED by `tests/db/numeric.test.ts` (D-032):** inserting `1.005` into `NUMERIC(18,2)` silently rounds to `1.01`; `NUMERIC(18,2)` accepts `NaN`; `SUM()` is unbounded (ten maximum amounts sum to 19 digits with no error).
- **Defence in depth (D-032):** money columns use the domain `app.money_amount` = unconstrained `NUMERIC` with `CHECK (VALUE <> 'NaN' AND scale(VALUE) <= 2 AND abs(VALUE) <= 9999999999999999.99)`. It rejects excess decimals (including `1.500`), `NaN`, `+/-Infinity` and out-of-range values. (A domain over `NUMERIC(18,2)` would round before the check runs, so it is deliberately unconstrained.) NOT NULL is declared on the column; domains pass NULL. No table uses the domain yet; Phase 1A money columns must.
- **Prisma adapter (D-027 M13, done):** `src/lib/db/money-adapter.ts` is the only place a `Prisma.Decimal` meets a `Money`: `moneyToDecimal` goes through the canonical string; `moneyFromDecimal` uses the exact `toFixed()` string and the strict `Money.parse`, so a stored value with excess decimals, `NaN`, `Infinity` or out of range is **rejected, never rounded**. Totals computed in SQL must be read back through it (it range-checks).
- A Zod `moneySchema` is added with the first API boundary that accepts money (Phase 1A).

## Tests (`src/lib/money/*.test.ts`)

- `money.test.ts`: table-driven valid/invalid grammar, every error code, range edges, arithmetic, comparison, `sum`, immutability, brand check, coercion, type-level `@ts-expect-error` checks, runtime forging attempts, and the M11 exclusion list.
- `money.property.test.ts`: fast-check 4.10.3, ≥1,000 runs per property, seed logged (`FC_SEED=<seed>` to reproduce, `FC_RUNS` to raise the volume). A **separate implementation (big.js 7.0.1, strict mode, test-only)** is the oracle for parse/format, add, subtract, compare, sum, negate and absolute value, including overflow; plus algebraic laws (commutativity, associativity, identity, inverse, total order, permutation-invariant sum), validation properties and coercion properties.
- `format.test.ts`: lakh/crore grouping and exactness at the extremes.
- **Mutation check (2026-11-27):** `money.ts` was deliberately broken in 11 ways (range off-by-one, accepting extra decimals, allowing negative zero, per-step sum checks, removing the coercion guard, removing the construction guard, inverted comparison, and others). The suite killed 10; the 11th was an *equivalent* mutant (BigInt has no negative zero).

## Compatibility with later modules

Vouchers: debit and credit lines are positive amounts; balance checks use `Money.sum` and `eq`. Inventory and GST: quantities and rates get their own types and scales; computed amounts pass an approved rounding function before becoming `Money`. Reports: PostgreSQL aggregates, `Money` parses the result, `formatInr` displays it. Multi-currency (Q-012) would need a currency-parameterised amount type and different column scales; it is out of scope.
