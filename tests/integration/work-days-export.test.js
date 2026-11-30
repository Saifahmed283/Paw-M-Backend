import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { mockPrisma } from "../setup.js";

vi.mock("../../src/lib/prisma.js", () => ({ prisma: mockPrisma }));
vi.mock("../../src/lib/logger.js", () => ({
  logger: { child: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() }) },
}));
vi.mock("../../src/middleware/auth.js", () => ({
  authenticateUser: (req, _res, next) => {
    req.user = { id: 1, role: "admin", username: "admin" };
    next();
  },
  requireStaff: (_req, _res, next) => next(),
}));

import workDayRoutes from "../../src/routes/work-days.js";

const app = express();
app.use(express.json());
app.use("/work-days", workDayRoutes);

describe("Workday export feed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.booking.findMany.mockResolvedValue([
      { id: "b1", date: "2026-11-20", ownerName: "Mona", phone: "0100", petName: "Luna", time: "10:00", status: "completed" },
    ]);
    mockPrisma.order.findMany.mockResolvedValue([
      {
        id: "o1", createdAt: new Date("2026-11-20T10:00:00Z"), customerName: "Mona", phone: "0100",
        total: 120, status: "completed", paymentStatus: "paid", paymentMethod: "cash", source: "pos",
      },
    ]);
    mockPrisma.payment.findMany.mockResolvedValue([
      {
        id: "p1", date: "2026-11-20", title: "POS sale", amount: 120, status: "paid",
        method: "cash", kind: "order", requestedBy: "admin", createdAt: new Date("2026-11-20T10:00:00Z"), orderId: "o1",
      },
    ]);
    mockPrisma.workSession.findMany.mockResolvedValue([]);
    mockPrisma.adminUser.findMany.mockResolvedValue([]);
  });

  it("returns all days with their bookings, orders and payments for export", async () => {
    const res = await request(app).get("/work-days/export");
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ date: "2026-11-20", revenue: 120, paymentsTotal: 120 });
    expect(res.body[0].bookings).toHaveLength(1);
    expect(res.body[0].orders).toHaveLength(1);
    expect(res.body[0].payments).toHaveLength(1);
  });

  it("does not treat /export as a date parameter", async () => {
    const res = await request(app).get("/work-days/export");
    expect(res.status).toBe(200);
    expect(res.body.error).toBeUndefined();
  });
});
