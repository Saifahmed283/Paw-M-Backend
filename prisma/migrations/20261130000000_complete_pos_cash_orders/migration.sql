-- POS cash sales are settled and handed over at the till. Staff no longer
-- confirm / mark them done again from the dashboard, so bring historical POS
-- cash sales that are already paid in line with the new completed state.
-- Store orders (source = 'store') keep the normal pending -> review flow.

UPDATE "Order"
SET "status" = 'completed'
WHERE "source" = 'pos'
  AND "paymentMethod" = 'cash'
  AND "paymentStatus" = 'paid'
  AND "status" IN ('pending', 'confirmed');
