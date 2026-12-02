import { prisma } from "./prisma.js";
import { notifyPushForNotification } from "./web-push.js";
import {
  getNotificationType,
  NOTIFICATION_TYPE_KEYS,
} from "./notify-types.js";

/**
 * Create a notification from a registered type + record data.
 *
 * The title/body come from the type registry so every scenario has a
 * consistent, detailed message. `data` is stored on the notification so the
 * frontend can link to the right record (orderId / bookingId / ...).
 */
export async function createTypedNotification(tx, { type, data }) {
  const def = getNotificationType(type);
  const title = data?.title ?? def.title;
  const body = def.body ? def.body(data) : (data?.body ?? "");
  const notification = await tx.notification.create({
    data: { type, title, body, data: data ?? undefined, readBy: [] },
  });
  // Push payloads deliberately contain no patient, owner, or medical details.
  void notifyPushForNotification(notification);
  return notification;
}

/**
 * Create a broadcast notification visible to all staff.
 * Kept for generic/admin broadcasts that don't fit a registered scenario.
 * Returns the created notification or null on failure.
 */
export async function createBroadcastNotification(tx, { type, title, body, data }) {
  try {
    const notification = await tx.notification.create({
      data: { type, title, body, data: data ?? undefined, readBy: [] },
    });
    // Push payloads deliberately contain no patient, owner, or medical details.
    void notifyPushForNotification(notification);
    return notification;
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Order notification scenarios
// ─────────────────────────────────────────────────────────────────────────

/** A new store order was placed (checkout, not settled at the POS till). */
export async function notifyOrderCreated({ order, source = "store" }) {
  const type = source === "pos" ? "order_pos_new" : "order_store_new";
  return createTypedNotification(prisma, {
    type,
    data: {
      orderId: order.id,
      customerName: order.customerName,
      total: order.total,
      paymentMethod: order.paymentMethod,
      source,
    },
  });
}

/** Cash payment was confirmed at the counter for an order. */
export async function notifyOrderPaymentConfirmed({ order, staffId }) {
  return createTypedNotification(prisma, {
    type: "order_payment_confirmed",
    data: {
      orderId: order.id,
      customerName: order.customerName,
      total: order.total,
      method: order.paymentMethod,
      staffId,
    },
  });
}

/** A customer submitted Fawry/InstaPay proof for an order. */
export async function notifyOrderProofSubmitted({ order, senderName }) {
  return createTypedNotification(prisma, {
    type: "order_payment_proof_submitted",
    data: {
      orderId: order.id,
      customerName: order.customerName,
      total: order.total,
      method: order.paymentMethod,
      senderName,
    },
  });
}

/** An admin approved a transfer/Fawry/InstaPay payment for an order. */
export async function notifyOrderPaymentApproved({ order, bankTransactionReference }) {
  return createTypedNotification(prisma, {
    type: "order_payment_approved",
    data: {
      orderId: order.id,
      customerName: order.customerName,
      total: order.total,
      method: order.paymentMethod,
      bankTransactionReference,
    },
  });
}

/** An admin rejected a transfer/Fawry/InstaPay payment for an order. */
export async function notifyOrderPaymentRejected({ order, reason }) {
  return createTypedNotification(prisma, {
    type: "order_payment_rejected",
    data: {
      orderId: order.id,
      customerName: order.customerName,
      total: order.total,
      method: order.paymentMethod,
      reason,
    },
  });
}

/** An order's status changed (e.g. pending → completed / cancelled). */
export async function notifyOrderStatusChanged({
  order,
  previousStatus,
  newStatus,
}) {
  return createTypedNotification(prisma, {
    type: "order_status_changed",
    data: {
      orderId: order.id,
      customerName: order.customerName,
      status: newStatus,
      previousStatus,
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────
// Booking / appointment notification scenarios
// ─────────────────────────────────────────────────────────────────────────

/** A new booking/reservation request was created. */
export async function notifyBookingCreated({ booking }) {
  return createTypedNotification(prisma, {
    type: "booking_request_new",
    data: {
      bookingId: booking.id,
      ownerName: booking.ownerName,
      petName: booking.petName,
      doctorName: booking.doctorName,
      date: booking.date,
      time: booking.time,
    },
  });
}

/** A booking appointment was confirmed. */
export async function notifyBookingConfirmed({ booking }) {
  return createTypedNotification(prisma, {
    type: "booking_confirmed",
    data: {
      bookingId: booking.id,
      ownerName: booking.ownerName,
      petName: booking.petName,
      doctorName: booking.doctorName,
      date: booking.date,
      time: booking.time,
    },
  });
}

/** A booking appointment was cancelled. */
export async function notifyBookingCancelled({ booking }) {
  return createTypedNotification(prisma, {
    type: "booking_cancelled",
    data: {
      bookingId: booking.id,
      ownerName: booking.ownerName,
      petName: booking.petName,
      doctorName: booking.doctorName,
      date: booking.date,
      time: booking.time,
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────
// Payroll
// ─────────────────────────────────────────────────────────────────────────

/** Payroll for a period is ready for review. */
export async function notifyPayrollReady({ periodStart, periodEnd }) {
  return createTypedNotification(prisma, {
    type: "payroll_ready",
    data: { periodStart, periodEnd },
  });
}
