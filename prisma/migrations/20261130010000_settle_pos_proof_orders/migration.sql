-- POS Fawry/InstaPay sales are settled by the cashier at the till, just like
-- POS cash. Bring historical POS proof sales in line: approve their queued
-- verification row, settle the order, and mirror the status onto its Payment.
-- Store orders (source = 'store') stay queued for admin confirmation.

WITH to_approve AS (
    SELECT DISTINCT ON (pv."orderId") pv."id"
    FROM "PaymentVerification" pv
    JOIN "Order" o ON o."id" = pv."orderId"
    WHERE pv."source" = 'pos_transfer'
      AND pv."decision" IN ('submitted', 'under_review')
      AND o."source" = 'pos'
      AND o."paymentMethod" IN ('fawry', 'instapay')
      AND o."paymentStatus" <> 'paid'
    ORDER BY pv."orderId", pv."createdAt" ASC
)
UPDATE "PaymentVerification" pv
SET "decision" = 'approved',
    "reviewedAt" = NOW(),
    "note" = 'POS payment settled at till (backfill)'
FROM to_approve
WHERE pv."id" = to_approve."id";

UPDATE "PaymentVerification" pv
SET "decision" = 'superseded'
FROM "Order" o
WHERE pv."orderId" = o."id"
  AND pv."decision" IN ('submitted', 'under_review')
  AND o."source" = 'pos'
  AND o."paymentMethod" IN ('fawry', 'instapay')
  AND o."paymentStatus" <> 'paid';

UPDATE "Order"
SET "paymentStatus" = 'paid',
    "status" = 'completed',
    "paidAt" = COALESCE("paidAt", NOW())
WHERE "source" = 'pos'
  AND "paymentMethod" IN ('fawry', 'instapay')
  AND "paymentStatus" <> 'paid'
  AND "status" <> 'cancelled';

UPDATE "Payment" p
SET "status" = 'paid'
FROM "Order" o
WHERE p."orderId" = o."id"
  AND p."kind" = 'order'
  AND o."source" = 'pos'
  AND o."paymentMethod" IN ('fawry', 'instapay')
  AND o."paymentStatus" = 'paid';
