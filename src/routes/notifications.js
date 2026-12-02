import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { logger } from "../lib/logger.js";
import { parsePagination, paginatedResponse } from "../lib/pagination.js";
import { resolveEmployeeId } from "../lib/resolve-employee.js";
import { authenticateUser, requireAdmin } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { createNotificationSchema } from "../schemas/notifications.js";
import { getVapidPublicKey, notifyPushForNotification, sendPushToUsers } from "../lib/web-push.js";

const router = Router();
const log = logger.child({ module: "routes/notifications" });

router.get("/push/public-key", (_req, res) => {
  const key = getVapidPublicKey();
  if (!key) return res.status(503).json({ error: "Web Push is not configured" });
  res.json({ publicKey: key });
});

router.post("/push/subscribe", authenticateUser, async (req, res) => {
  try {
    const subscription = req.body?.subscription;
    const endpoint = subscription?.endpoint;
    const p256dh = subscription?.keys?.p256dh;
    const auth = subscription?.keys?.auth;
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://") ||
        typeof p256dh !== "string" || typeof auth !== "string") {
      return res.status(400).json({ error: "Invalid push subscription" });
    }
    await prisma.webPushSubscription.upsert({
      where: { endpoint },
      create: { userId: req.user.id, endpoint, p256dh, auth, userAgent: String(req.headers["user-agent"] || "").slice(0, 300) },
      update: { userId: req.user.id, p256dh, auth, userAgent: String(req.headers["user-agent"] || "").slice(0, 300) },
    });
    res.status(201).json({ success: true });
  } catch (error) {
    log.error({ err: error }, "failed to save push subscription");
    res.status(500).json({ error: "Failed to register this device" });
  }
});

router.delete("/push/subscribe", authenticateUser, async (req, res) => {
  try {
    const endpoint = req.body?.endpoint;
    if (typeof endpoint !== "string") return res.status(400).json({ error: "Invalid endpoint" });
    await prisma.webPushSubscription.deleteMany({ where: { endpoint, userId: req.user.id } });
    res.json({ success: true });
  } catch (error) {
    log.error({ err: error }, "failed to remove push subscription");
    res.status(500).json({ error: "Failed to remove this device" });
  }
});

router.post("/push/test", authenticateUser, async (req, res) => {
  try {
    const result = await sendPushToUsers([req.user.id], {});
    res.json({ success: true, sent: result.sent });
  } catch (error) {
    log.error({ err: error }, "push test failed");
    res.status(500).json({ error: "Push test failed" });
  }
});

router.get("/me", authenticateUser, async (req, res) => {
  try {
    const employeeId = await resolveEmployeeId(req.user.id);
    const p = parsePagination(req.query);
    const where = employeeId
      ? { OR: [{ targetUserId: employeeId }, { targetUserId: null }] }
      : { targetUserId: null };
    const [notifications, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: p.skip,
        take: p.limit,
      }),
      prisma.notification.count({ where }),
    ]);
    const list = notifications.map((n) => ({
      ...n,
      isRead: Boolean(
        employeeId && Array.isArray(n.readBy) && n.readBy.includes(employeeId),
      ),
    }));
    res.json(paginatedResponse(list, total, p));
  } catch (error) {
    log.error({ err: error }, "failed to fetch notifications");
    res.status(500).json({ error: "Failed to fetch notifications" });
  }
});

router.patch("/:id/read", authenticateUser, async (req, res) => {
  try {
    const employeeId = await resolveEmployeeId(req.user.id);
    if (!employeeId) return res.status(400).json({ error: "No employee profile found." });
    const notification = await prisma.notification.findUnique({ where: { id: req.params.id } });
    if (!notification) return res.status(404).json({ error: "Notification not found" });
    const readBy = notification.readBy || [];
    if (!readBy.includes(employeeId)) {
      readBy.push(employeeId);
      await prisma.notification.update({ where: { id: req.params.id }, data: { readBy } });
    }
    res.json({ success: true });
  } catch (error) {
    log.error({ err: error }, "failed to mark notification as read");
    res.status(500).json({ error: "Failed to mark notification as read" });
  }
});

router.post("/broadcast", authenticateUser, requireAdmin, validate(createNotificationSchema), async (req, res) => {
  try {
    const { type, title, body, data } = req.validated.body;
    const notification = await prisma.notification.create({
      data: { type, title, body, data: data || null, targetUserId: null, readBy: [] },
    });
    await notifyPushForNotification(notification);
    res.status(201).json(notification);
  } catch (error) {
    log.error({ err: error }, "failed to create notification");
    res.status(500).json({ error: "Failed to create notification" });
  }
});

export default router;
