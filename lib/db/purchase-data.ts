/**
 * Demo purchase orders and supplier payments (DEMO_TODAY = 2026-11-04).
 * Covers every state: fully paid, partly paid, overdue, partly received,
 * late, advance paid, draft and cancelled.
 *
 * Seeded receipts are history — their stock is already in the seeded batches,
 * so they carry no batchId.
 */
import type { GoodsReceipt, PurchaseOrder, PurchaseOrderLine, SupplierPayment } from "@/lib/types";
import { STAFF } from "@/lib/db/inventory-data";

const line = (
  id: string,
  itemId: string,
  unitName: string,
  factor: number,
  quantity: number,
  rate: number,
  receivedQty = 0
): PurchaseOrderLine => ({ id, itemId, unitName, factor, quantity, rate, receivedBase: receivedQty * factor });

const grn = (
  id: string,
  date: string,
  invoiceNo: string,
  lines: { line: PurchaseOrderLine; batchNumber: string; expiryDate: string; qty: number }[],
  warehouseId = "wh-01"
): GoodsReceipt => ({
  id,
  date,
  invoiceNo,
  warehouseId,
  receivedBy: STAFF.storeKeeper,
  lines: lines.map(({ line: l, batchNumber, expiryDate, qty }) => ({
    lineId: l.id,
    itemId: l.itemId,
    batchNumber,
    expiryDate,
    quantity: qty * l.factor,
    value: Math.round(qty * l.rate * 100) / 100,
  })),
});

/* PO-2610-001 · Beximco · received in full, paid in full */
const p1a = line("pol-001", "prod-01", "Box", 240, 40, 528, 40);
const p1b = line("pol-002", "prod-11", "Box", 30, 20, 960, 20);

/* PO-2610-002 · Square · received in full, partly paid (not yet due) */
const p2a = line("pol-003", "prod-02", "Box", 100, 30, 410, 30);
const p2b = line("pol-004", "prod-07", "Box", 10, 10, 1500, 10);
const p2c = line("pol-005", "prod-09", "Box", 50, 20, 360, 20);

/* PO-2610-003 · Medical & Diagnostic · partly received, late, advance paid, overdue */
const p3a = line("pol-006", "prod-05", "Kit", 1, 40, 2500, 40);
const p3b = line("pol-007", "prod-04", "Carton", 10, 20, 3800, 12);

/* PO-2611-004 · Incepta · ordered, not delivered yet */
const p4a = line("pol-008", "prod-03", "Box", 30, 50, 384);

/* PO-2611-005 · Healthcare · draft */
const p5a = line("pol-009", "prod-06", "Box", 100, 25, 560);

/* PO-2610-006 · Orion · cancelled */
const p6a = line("pol-010", "prod-10", "Carton", 20, 30, 1440);

/* PO-2610-007 · Novo Nordisk · ordered, late, advance paid */
const p7a = line("pol-011", "prod-08", "Vial", 1, 100, 420);

export const seedPurchaseOrders: PurchaseOrder[] = [
  {
    id: "PO-2611-005",
    supplierId: "sup-04",
    warehouseId: "wh-01",
    status: "DRAFT",
    orderDate: "2026-11-03",
    expectedDate: "2026-11-07",
    paymentTermsDays: 30,
    lines: [p5a],
    receipts: [],
    source: "REORDER",
    createdBy: STAFF.inventoryManager,
    createdAt: "2026-11-03T11:20:00+06:00",
    note: "Raised from the reorder screen — confirm rate with depot before sending.",
  },
  {
    id: "PO-2611-004",
    supplierId: "sup-03",
    warehouseId: "wh-01",
    status: "ORDERED",
    orderDate: "2026-11-02",
    expectedDate: "2026-11-06",
    paymentTermsDays: 30,
    supplierRef: "INC-Q-5521",
    lines: [p4a],
    receipts: [],
    source: "MANUAL",
    createdBy: STAFF.inventoryManager,
    createdAt: "2026-11-02T10:05:00+06:00",
    orderedAt: "2026-11-02T10:30:00+06:00",
  },
  {
    id: "PO-2610-007",
    supplierId: "sup-06",
    warehouseId: "wh-01",
    status: "ORDERED",
    orderDate: "2026-10-28",
    expectedDate: "2026-11-01",
    paymentTermsDays: 15,
    supplierRef: "NN-BD-PI-0912",
    lines: [p7a],
    receipts: [],
    source: "MANUAL",
    createdBy: STAFF.inventoryManager,
    createdAt: "2026-10-28T09:40:00+06:00",
    orderedAt: "2026-10-28T09:45:00+06:00",
    note: "Cold chain — receive straight into the Tejgaon cold room.",
  },
  {
    id: "PO-2610-003",
    supplierId: "sup-08",
    warehouseId: "wh-01",
    status: "PARTIALLY_RECEIVED",
    orderDate: "2026-10-10",
    expectedDate: "2026-10-16",
    paymentTermsDays: 15,
    lines: [p3a, p3b],
    receipts: [
      grn("GRN-2610-014", "2026-10-17", "MDS-INV-30418", [
        { line: p3a, batchNumber: "NS1-K-2609", expiryDate: "2027-09-30", qty: 40 },
        { line: p3b, batchNumber: "GLV-M-2610", expiryDate: "2029-10-01", qty: 12 },
      ]),
    ],
    source: "MANUAL",
    createdBy: STAFF.inventoryManager,
    createdAt: "2026-10-10T12:00:00+06:00",
    orderedAt: "2026-10-10T12:10:00+06:00",
    note: "Gloves: supplier promised the remaining 8 cartons next week.",
  },
  {
    id: "PO-2610-002",
    supplierId: "sup-02",
    warehouseId: "wh-01",
    status: "RECEIVED",
    orderDate: "2026-10-22",
    expectedDate: "2026-10-25",
    paymentTermsDays: 30,
    lines: [p2a, p2b, p2c],
    receipts: [
      grn("GRN-2610-019", "2026-10-25", "SQ-CH-118842", [
        { line: p2a, batchNumber: "SQ-SEC-2610", expiryDate: "2028-09-30", qty: 30 },
        { line: p2b, batchNumber: "SQ-CFT-2609", expiryDate: "2028-08-31", qty: 10 },
        { line: p2c, batchNumber: "SQ-FX-2610", expiryDate: "2028-10-31", qty: 20 },
      ]),
    ],
    source: "REORDER",
    createdBy: STAFF.inventoryManager,
    createdAt: "2026-10-22T09:15:00+06:00",
    orderedAt: "2026-10-22T09:20:00+06:00",
    closedAt: "2026-10-25T16:00:00+06:00",
  },
  {
    id: "PO-2610-001",
    supplierId: "sup-01",
    warehouseId: "wh-01",
    status: "RECEIVED",
    orderDate: "2026-10-05",
    expectedDate: "2026-10-08",
    paymentTermsDays: 15,
    supplierRef: "BEX-Q-7781",
    lines: [p1a, p1b],
    receipts: [
      grn("GRN-2610-006", "2026-10-08", "BEX-INV-77812", [
        { line: p1a, batchNumber: "BEX-NX-2609", expiryDate: "2028-08-31", qty: 40 },
        { line: p1b, batchNumber: "BEX-AZ-2608", expiryDate: "2028-07-31", qty: 20 },
      ]),
    ],
    source: "MANUAL",
    createdBy: STAFF.inventoryManager,
    createdAt: "2026-10-05T10:00:00+06:00",
    orderedAt: "2026-10-05T10:05:00+06:00",
    closedAt: "2026-10-08T15:30:00+06:00",
  },
  {
    id: "PO-2610-006",
    supplierId: "sup-07",
    warehouseId: "wh-02",
    status: "CANCELLED",
    orderDate: "2026-10-01",
    expectedDate: "2026-10-04",
    paymentTermsDays: 30,
    lines: [p6a],
    receipts: [],
    source: "MANUAL",
    createdBy: STAFF.inventoryManager,
    createdAt: "2026-10-01T14:00:00+06:00",
    orderedAt: "2026-10-01T14:05:00+06:00",
    cancelledAt: "2026-10-03T11:00:00+06:00",
    cancelReason: "Supplier out of stock — ordered from another depot instead.",
  },
];

export const seedSupplierPayments: SupplierPayment[] = [
  {
    id: "SP-2610-011",
    supplierId: "sup-01",
    purchaseOrderId: "PO-2610-001",
    date: "2026-10-20",
    amount: 40320,
    method: "BANK_TRANSFER",
    accountId: "acc-02",
    reference: "DBBL-NPSB-889120",
    recordedBy: STAFF.superAdmin,
    recordedAt: "2026-10-20T13:00:00+06:00",
  },
  {
    id: "SP-2610-012",
    supplierId: "sup-08",
    purchaseOrderId: "PO-2610-003",
    date: "2026-10-11",
    amount: 50000,
    method: "CHEQUE",
    accountId: "acc-02",
    reference: "CHQ 0045817",
    note: "Advance against order",
    recordedBy: STAFF.superAdmin,
    recordedAt: "2026-10-11T12:00:00+06:00",
  },
  {
    id: "SP-2610-015",
    supplierId: "sup-02",
    purchaseOrderId: "PO-2610-002",
    date: "2026-10-30",
    amount: 15000,
    method: "BKASH",
    accountId: "acc-03",
    reference: "BK9X7T21QA",
    recordedBy: STAFF.superAdmin,
    recordedAt: "2026-10-30T17:10:00+06:00",
  },
  {
    id: "SP-2611-002",
    supplierId: "sup-06",
    purchaseOrderId: "PO-2610-007",
    date: "2026-11-01",
    amount: 20000,
    method: "BANK_TRANSFER",
    accountId: "acc-02",
    reference: "DBBL-NPSB-902233",
    note: "Advance — balance on delivery",
    recordedBy: STAFF.superAdmin,
    recordedAt: "2026-11-01T11:00:00+06:00",
  },
  {
    id: "SP-2611-003",
    supplierId: "sup-01",
    date: "2026-11-02",
    amount: 50000,
    method: "CHEQUE",
    accountId: "acc-02",
    reference: "CHQ 0045822",
    note: "Part payment of previous balance",
    recordedBy: STAFF.superAdmin,
    recordedAt: "2026-11-02T12:30:00+06:00",
  },
];
