"""
Build a customer/orders report (Excel) from a reset backup JSON.
Read-only: this never touches the database.

Visits are counted as distinct clinic days (Africa/Cairo), matching the app's
`todayStr` day key. Walk-in grouping mirrors backend `walkInKey`:
  - >=7 phone digits -> key by last 15 digits
  - otherwise        -> key by normalized name
"""
import argparse
import json
import os
import re
from datetime import datetime
from collections import defaultdict

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

try:
    from zoneinfo import ZoneInfo
    CAIRO = ZoneInfo("Africa/Cairo")
except Exception:  # pragma: no cover
    CAIRO = None

CURRENCY = "EGP"


def clinic_day(iso):
    try:
        dt = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except Exception:
        return "", ""
    if CAIRO is not None:
        local = dt.astimezone(CAIRO)
    else:
        local = dt
    return local.strftime("%Y-%m-%d"), local.strftime("%Y-%m-%d %H:%M")


def walk_in_key(name, phone):
    digits = re.sub(r"\D", "", str(phone or ""))
    if len(digits) >= 7:
        return "p:" + digits[-15:]
    norm = re.sub(r"\s+", "-", str(name or "").strip().lower())
    return ("n:" + norm) if norm else ""


def money(n):
    return round(float(n or 0) + 1e-9, 2)


def items_to_text(items):
    parts = []
    for it in items or []:
        name = str(it.get("name") or it.get("label") or "").strip()
        qty = it.get("qty", it.get("quantity", 1))
        if name:
            parts.append(f"{name} x{int(qty) if str(qty).isdigit() else qty}")
    return "; ".join(parts)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--orders", required=True, help="path to order.json from the backup")
    ap.add_argument("--out", required=True, help="output .xlsx path")
    args = ap.parse_args()

    with open(args.orders, "r", encoding="utf-8") as f:
        orders = json.load(f)

    # ---- Build customer groups -------------------------------------------
    groups = {}
    order_rows = []
    item_rows = []

    for o in orders:
        day, dt_txt = clinic_day(o.get("createdAt"))
        items = o.get("items") or []
        key = walk_in_key(o.get("customerName"), o.get("phone")) or "n:(blank)"
        g = groups.setdefault(key, {
            "key": key, "name": "", "phone": "", "email": "",
            "name_at": "", "phone_at": "", "email_at": "",
            "orders": 0, "visit_days": set(), "total": 0.0,
            "first": None, "last": None, "items": defaultdict(float),
        })
        # latest non-empty field wins (same as the app's setField)
        for field in ("name", "phone", "email"):
            val = o.get({"name": "customerName"}.get(field, field), "")
            val = val if field != "name" else o.get("customerName", "")
            if val:
                at = str(o.get("createdAt") or "")
                if at >= g[field + "_at"]:
                    g[field] = val
                    g[field + "_at"] = at
        g["orders"] += 1
        g["visit_days"].add(day)
        g["total"] = money(g["total"] + float(o.get("total") or 0))
        if day:
            g["first"] = day if g["first"] is None or day < g["first"] else g["first"]
            g["last"] = day if g["last"] is None or day > g["last"] else g["last"]
        for it in items:
            nm = str(it.get("name") or it.get("label") or "").strip() or "(unnamed)"
            qty = it.get("qty", it.get("quantity", 1))
            try:
                qty = float(qty)
            except Exception:
                qty = 1
            g["items"][nm] += qty
            price = float(it.get("price") or 0)
            item_rows.append([
                o.get("id"), day, dt_txt, o.get("customerName"), o.get("phone"),
                nm, qty, money(price), money(price * qty),
                o.get("status"), o.get("source"),
            ])
        order_rows.append([
            o.get("id"), day, dt_txt, o.get("customerName"), o.get("phone"),
            o.get("email"), items_to_text(items), len(items),
            money(o.get("total")), o.get("status"), o.get("paymentStatus"),
            o.get("paymentMethod"), o.get("source"),
            money(o.get("discountAmount")), "yes" if o.get("archived") else "",
        ])

    cust_rows = []
    for g in groups.values():
        items_txt = "; ".join(
            f"{nm} x{int(q) if q == int(q) else q}" for nm, q in
            sorted(g["items"].items(), key=lambda kv: (-kv[1], kv[0]))
        )
        cust_rows.append([
            g["name"] or "(unknown)", g["phone"], g["email"],
            g["orders"], len(g["visit_days"]), money(g["total"]),
            g["first"] or "", g["last"] or "", items_txt,
        ])
    cust_rows.sort(key=lambda r: (-r[5], str(r[0]).lower()))

    # ---- Write workbook ---------------------------------------------------
    wb = Workbook()
    title_fill = PatternFill("solid", fgColor="1F2937")
    head_fill = PatternFill("solid", fgColor="4F46E5")
    head_font = Font(color="FFFFFF", bold=True)
    thin = Side(style="thin", color="D1D5DB")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    def style_header(ws, row=1):
        for c in ws[row]:
            c.fill = head_fill
            c.font = head_font
            c.alignment = Alignment(vertical="center", horizontal="center", wrap_text=True)
            c.border = border

    def autosize(ws, widths, freeze="A2"):
        for i, w in enumerate(widths, start=1):
            ws.column_dimensions[get_column_letter(i)].width = w
        ws.freeze_panes = freeze
        ws.auto_filter.ref = ws.dimensions

    # Summary
    ws = wb.active
    ws.title = "Summary"
    total_revenue = money(sum(float(o.get("total") or 0) for o in orders))
    dates = sorted({clinic_day(o.get("createdAt"))[0] for o in orders if o.get("createdAt")})
    status_counts = defaultdict(int)
    for o in orders:
        status_counts[str(o.get("status"))] += 1
    ws["A1"] = "Paw-M Clinic - Customers & Orders Report"
    ws["A1"].font = Font(size=16, bold=True, color="1F2937")
    ws["A2"] = "Source: reset backup (read-only). Not restored to the live system."
    ws["A2"].font = Font(italic=True, color="6B7280")
    rows = [
        ("Total orders", len(orders)),
        ("Distinct walk-in customers", len(cust_rows)),
        ("Total value", f"{total_revenue:,.2f} {CURRENCY}"),
        ("Date range", f"{dates[0] if dates else '-'}  to  {dates[-1] if dates else '-'}"),
    ]
    r = 4
    for label, val in rows:
        ws.cell(r, 1, label).font = Font(bold=True)
        ws.cell(r, 2, val)
        r += 1
    r += 1
    ws.cell(r, 1, "Orders by status").font = Font(bold=True)
    r += 1
    for st, cnt in sorted(status_counts.items()):
        ws.cell(r, 1, st)
        ws.cell(r, 2, cnt)
        r += 1
    ws.column_dimensions["A"].width = 32
    ws.column_dimensions["B"].width = 34

    # Customers
    ws = wb.create_sheet("Customers")
    ws.append(["Customer", "Phone", "Email", "Orders", "Visits (days)",
               f"Total ({CURRENCY})", "First order", "Last order", "Items ordered"])
    for row in cust_rows:
        ws.append(row)
    style_header(ws)
    autosize(ws, [26, 18, 26, 8, 12, 14, 12, 12, 70])
    for row in ws.iter_rows(min_row=2):
        row[8].alignment = Alignment(wrap_text=True, vertical="top")
        row[5].number_format = "#,##0.00"
        for c in row:
            c.border = border

    # Orders
    ws = wb.create_sheet("Orders")
    ws.append(["Order ID", "Date", "Date/time", "Customer", "Phone", "Email",
               "Items", "Lines", f"Total ({CURRENCY})", "Status", "Payment",
               "Method", "Source", "Discount", "Archived"])
    for row in order_rows:
        ws.append(row)
    style_header(ws)
    autosize(ws, [14, 12, 17, 22, 16, 22, 46, 7, 13, 12, 12, 10, 9, 10, 9])
    for row in ws.iter_rows(min_row=2):
        row[6].alignment = Alignment(wrap_text=True, vertical="top")
        row[8].number_format = "#,##0.00"
        row[13].number_format = "#,##0.00"
        for c in row:
            c.border = border

    # Order items
    ws = wb.create_sheet("Order Items")
    ws.append(["Order ID", "Date", "Date/time", "Customer", "Phone",
               "Product", "Qty", f"Unit price ({CURRENCY})", f"Line total ({CURRENCY})",
               "Status", "Source"])
    for row in item_rows:
        ws.append(row)
    style_header(ws)
    autosize(ws, [14, 12, 17, 22, 16, 40, 7, 15, 15, 12, 9])
    for row in ws.iter_rows(min_row=2):
        row[7].number_format = "#,##0.00"
        row[8].number_format = "#,##0.00"
        for c in row:
            c.border = border

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    wb.save(args.out)
    print("Wrote", args.out)
    print(f"orders={len(orders)} customers={len(cust_rows)} items={len(item_rows)} revenue={total_revenue}")


if __name__ == "__main__":
    main()
