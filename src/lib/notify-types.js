/**
 * Notification type registry for Paw-M.
 *
 * Every notification scenario gets its own `type` string, a default title, a
 * body template (a function receiving the record data and returning the
 * message), and the dashboard tab the notification links to.
 *
 * Icon keys mirror the Lucide icons imported in the frontend's
 * NotificationBell.tsx so the two stay in sync.
 */

// Format money consistently across all notification bodies.
function money(amount) {
  return Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const NOTIFICATION_TYPES = {
  // ── Orders ──────────────────────────────────────────────────────────
  order_store_new: {
    title: "New store order",
    tab: "orders",
    icon: "ShoppingBag",
    body: ({ customerName, total, paymentMethod, orderId }) =>
      `${customerName} placed a new store order for EGP ${money(total)} (${paymentMethod}).`,
  },
  order_pos_new: {
    title: "New POS order",
    tab: "orders",
    icon: "ShoppingBag",
    body: ({ customerName, total, paymentMethod, orderId }) =>
      `${customerName} placed a new POS order for EGP ${money(total)} (${paymentMethod}) — settled at the till.`,
  },
  order_payment_confirmed: {
    title: "Order payment confirmed",
    tab: "orders",
    icon: "CheckCheck",
    body: ({ customerName, total, orderId, method, staffId }) =>
      `Payment of EGP ${money(total)} confirmed for order ${orderId} (${customerName}, ${method}) by staff #${staffId}.`,
  },
  order_payment_proof_submitted: {
    title: "Order payment proof submitted",
    tab: "orders",
    icon: "ListChecks",
    body: ({ customerName, total, orderId, method, senderName }) =>
      `Payment proof submitted for order ${orderId} (${customerName}, ${method}) by ${senderName || "the customer"} — awaiting review.`,
  },
  order_payment_approved: {
    title: "Order payment approved",
    tab: "orders",
    icon: "Check",
    body: ({ customerName, total, orderId, method, bankTransactionReference }) =>
      `Payment for order ${orderId} (${customerName}, EGP ${money(total)}, ${method}) approved${bankTransactionReference ? ` (ref: ${bankTransactionReference})` : ""}.`,
  },
  order_payment_rejected: {
    title: "Order payment rejected",
    tab: "orders",
    icon: "DollarSign",
    body: ({ customerName, total, orderId, method, reason }) =>
      `Payment for order ${orderId} (${customerName}, ${method}) was rejected${reason ? `: ${reason}` : ""}.`,
  },
  order_status_changed: {
    title: "Order status updated",
    tab: "orders",
    icon: "ListChecks",
    body: ({ customerName, orderId, status, previousStatus }) =>
      `Order ${orderId} (${customerName}) status changed from "${previousStatus}" to "${status}".`,
  },

  // ── Bookings / Appointments ─────────────────────────────────────────
  booking_request_new: {
    title: "New booking request",
    tab: "requests",
    icon: "CalendarCheck",
    body: ({ ownerName, petName, doctorName, date, time, bookingId }) =>
      `${ownerName} booked ${petName} with ${doctorName} on ${date} at ${time}. New reservation awaiting confirmation.`,
  },
  booking_confirmed: {
    title: "Booking appointment confirmed",
    tab: "requests",
    icon: "CalendarCheck",
    body: ({ ownerName, petName, doctorName, date, time, bookingId }) =>
      `Appointment for ${petName} with ${doctorName} on ${date} at ${time} has been confirmed.`,
  },
  booking_cancelled: {
    title: "Booking cancelled",
    tab: "requests",
    icon: "Bell",
    body: ({ ownerName, petName, doctorName, date, time, bookingId }) =>
      `Appointment for ${petName} with ${doctorName} on ${date} at ${time} has been cancelled.`,
  },

  // ── Payroll ─────────────────────────────────────────────────────────
  payroll_ready: {
    title: "Payroll is ready",
    tab: "payroll",
    icon: "DollarSign",
    body: ({ periodStart, periodEnd }) =>
      `Payroll for ${periodStart} – ${periodEnd} is ready for review.`,
  },
};

/** Look up a registered notification type definition. */
export function getNotificationType(type) {
  const def = NOTIFICATION_TYPES[type];
  if (!def) {
    throw new Error(`Unknown notification type: ${type}`);
  }
  return def;
}

/** List of all registered notification type keys. */
export const NOTIFICATION_TYPE_KEYS = Object.keys(NOTIFICATION_TYPES);
