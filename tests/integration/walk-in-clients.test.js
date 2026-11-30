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
  requireAdmin: (_req, _res, next) => next(),
  requirePayrollOrAdmin: (_req, _res, next) => next(),
}));

import clientsRoutes from "../../src/routes/clients.js";

const app = express();
app.use(express.json());
app.use("/clients", clientsRoutes);

const at = (day) => new Date(`2026-11-${day}T10:00:00.000Z`);

describe("Walk-in clients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.order.findMany.mockResolvedValue([
      {
        id: "o1", customerName: "Mona", phone: "01001234567", email: "",
        total: 120, status: "completed", paymentStatus: "paid", paymentMethod: "cash",
        source: "pos", items: [], createdAt: at("20"),
      },
      {
        id: "o2", customerName: "Mona A.", phone: "010-0123-4567", email: "",
        total: 80, status: "completed", paymentStatus: "paid", paymentMethod: "cash",
        source: "pos", items: [], createdAt: at("21"),
      },
    ]);
    mockPrisma.booking.findMany.mockResolvedValue([
      {
        id: "b1", ownerName: "Mona", phone: "01001234567", email: "mona@example.test",
        petName: "Luna", date: "2026-11-19", time: "10:00", status: "completed",
        createdAt: at("19"),
      },
    ]);
    mockPrisma.payment.findMany.mockResolvedValue([
      { id: "p1", orderId: "o1", bookingId: null, amount: 120, status: "paid", date: "2026-11-20", title: "POS", method: "cash", createdAt: at("20") },
      { id: "p2", orderId: "o2", bookingId: null, amount: 80, status: "unpaid", date: "2026-11-21", title: "POS", method: "cash", createdAt: at("21") },
      { id: "p3", orderId: "o3", bookingId: null, amount: 999, status: "paid", date: "2026-11-20", title: "Other", method: "cash", createdAt: at("20") },
    ]);
  });

  it("groups clinic and store activity by phone into one walk-in client", async () => {
    const res = await request(app).get("/clients/walk-ins");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const client = res.body.data[0];
    expect(client).toMatchObject({
      fullName: "Mona A.",
      phone: "010-0123-4567",
      email: "mona@example.test",
      visitsCount: 3,
      bookingsCount: 1,
      ordersCount: 2,
      petsCount: 1,
      totalPaid: 120,
      outstanding: 80,
    });
    expect(client.key).toBe("p:01001234567");
  });

  it("counts a store-only transaction as a visit day", async () => {
    mockPrisma.order.findMany.mockResolvedValue([
      {
        id: "o3", customerName: "Nadia", phone: "01009999999", email: "",
        total: 50, status: "completed", paymentStatus: "paid", paymentMethod: "instapay",
        source: "store", items: [], createdAt: at("18"),
      },
    ]);
    mockPrisma.booking.findMany.mockResolvedValue([]);
    mockPrisma.payment.findMany.mockResolvedValue([]);

    const res = await request(app).get("/clients/walk-ins");
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      fullName: "Nadia",
      visitsCount: 1,
      bookingsCount: 0,
      ordersCount: 1,
    });
  });

  it("returns the full history for one walk-in client", async () => {
    const res = await request(app).get("/clients/walk-ins/p%3A01001234567");
    expect(res.status).toBe(200);
    expect(res.body.orders).toHaveLength(2);
    expect(res.body.bookings).toHaveLength(1);
    expect(res.body.payments).toHaveLength(2);
  });

  it("returns 404 for an unknown walk-in key", async () => {
    const res = await request(app).get("/clients/walk-ins/p%3A00000000000");
    expect(res.status).toBe(404);
  });
});
