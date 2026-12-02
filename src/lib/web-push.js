import * as webpush from "web-push";
import { prisma } from "./prisma.js";
import { logger } from "./logger.js";

const log = logger.child({ module: "web-push" });
let configured = false;

function configure() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (
    !publicKey ||
    !privateKey ||
    !subject ||
    (!subject.startsWith("mailto:") && !subject.startsWith("https://"))
  ) return false;
  if (!configured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    configured = true;
  }
  return true;
}

export function getVapidPublicKey() {
  const subject = process.env.VAPID_SUBJECT;
  if (
    !process.env.VAPID_PUBLIC_KEY ||
    !process.env.VAPID_PRIVATE_KEY ||
    !subject ||
    (!subject.startsWith("mailto:") && !subject.startsWith("https://"))
  ) return null;
  return process.env.VAPID_PUBLIC_KEY;
}

export async function sendPushToUsers(userIds, notification) {
  if (!configure() || !userIds?.length) return { sent: 0, skipped: true };
  const subscriptions = await prisma.webPushSubscription.findMany({
    where: { userId: { in: [...new Set(userIds)] } },
  });
  const payload = JSON.stringify({
    title: "PAW Clinic",
    body: "You have a new clinic update.",
    url: "/dashboard",
    tag: `paw-clinic-update-${notification?.id || Date.now()}`,
  });
  let sent = 0;
  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, payload, { TTL: 60 * 60 });
      sent += 1;
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        await prisma.webPushSubscription.deleteMany({ where: { id: subscription.id } });
      } else {
        log.warn({ err: error, subscriptionId: subscription.id }, "push delivery failed");
      }
    }
  }));
  return { sent, skipped: false };
}

export async function notifyPushForNotification(notification) {
  try {
    let users = [];
    if (notification.targetUserId && notification.type === "task") {
      users = await prisma.adminUser.findMany({
        where: {
          OR: [
            { role: "admin" },
            { role: "staff", employeeId: notification.targetUserId },
          ],
        },
        select: { id: true },
      });
    } else if (notification.targetUserId && notification.type === "payroll") {
      users = await prisma.adminUser.findMany({
        where: {
          OR: [
            { role: "admin" },
            { role: "payroll", employeeId: notification.targetUserId },
          ],
        },
        select: { id: true },
      });
    } else if (notification.type === "payroll") {
      users = await prisma.adminUser.findMany({
        where: { role: { in: ["admin", "payroll"] } },
        select: { id: true },
      });
    } else if (notification.type === "task") {
      users = await prisma.adminUser.findMany({
        where: { role: "admin" },
        select: { id: true },
      });
    } else {
      users = await prisma.adminUser.findMany({
        where: { role: "admin" },
        select: { id: true },
      });
    }
    return await sendPushToUsers(users.map((user) => user.id), notification);
  } catch (error) {
    log.error({ err: error }, "could not dispatch notification push");
    return { sent: 0, skipped: true };
  }
}
