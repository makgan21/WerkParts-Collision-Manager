import {
  db,
  crossReferencesTable,
  invoiceItemsTable,
  invoicesTable,
  partsTable,
} from "@workspace/db";

type InvoiceRow = typeof invoicesTable.$inferSelect;
type InvoiceItemRow = typeof invoiceItemsTable.$inferSelect;
type CatalogPart = {
  id: number;
  partNumber: string;
  description: string;
  priceEach: string | null;
};

export type ResolvedCost = {
  unitCost: number;
  isEstimated: boolean;
};

export type ReportDataset = {
  invoices: InvoiceRow[];
  invoiceItems: InvoiceItemRow[];
  resolvedCosts: Map<number, ResolvedCost>;
  estimatedCostItemCount: number;
  findCatalogPart: (item: InvoiceItemRow) => CatalogPart | undefined;
};

export function parseCost(value: string | null | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export async function loadReportDataset(): Promise<ReportDataset> {
  const [invoices, invoiceItems, parts, crossReferences] = await Promise.all([
    db.select().from(invoicesTable),
    db.select().from(invoiceItemsTable),
    db
      .select({
        id: partsTable.id,
        partNumber: partsTable.partNumber,
        description: partsTable.description,
        priceEach: partsTable.priceEach,
      })
      .from(partsTable)
      .orderBy(partsTable.id),
    db
      .select({
        partId: crossReferencesTable.partId,
        referenceNumber: crossReferencesTable.referenceNumber,
      })
      .from(crossReferencesTable)
      .orderBy(crossReferencesTable.id),
  ]);

  const partsById = new Map(parts.map((part) => [part.id, part]));
  const partsByNumber = new Map<string, (typeof parts)[number]>();
  for (const part of parts) {
    const key = part.partNumber.trim().toLowerCase();
    if (key && !partsByNumber.has(key)) partsByNumber.set(key, part);
  }

  const partIdByCrossReference = new Map<string, number>();
  for (const reference of crossReferences) {
    const key = reference.referenceNumber.trim().toLowerCase();
    if (key && !partIdByCrossReference.has(key)) {
      partIdByCrossReference.set(key, reference.partId);
    }
  }

  const findCatalogPart = (item: InvoiceItemRow) => {
    const byId = item.partId == null ? undefined : partsById.get(item.partId);
    if (byId) return byId;

    const normalizedPartNumber = item.partNumber.trim().toLowerCase();
    const byNumber = partsByNumber.get(normalizedPartNumber);
    if (byNumber) return byNumber;

    const crossReferencePartId =
      partIdByCrossReference.get(normalizedPartNumber);
    return crossReferencePartId == null
      ? undefined
      : partsById.get(crossReferencePartId);
  };

  const resolvedCosts = new Map<number, ResolvedCost>();
  let estimatedCostItemCount = 0;

  for (const item of invoiceItems) {
    const storedCost = parseCost(item.unitCost);
    if (storedCost != null) {
      resolvedCosts.set(item.id, {
        unitCost: storedCost,
        isEstimated: item.unitCostIsEstimated,
      });
    } else {
      const catalogCost = parseCost(findCatalogPart(item)?.priceEach);
      if (catalogCost != null) {
        resolvedCosts.set(item.id, { unitCost: catalogCost, isEstimated: false });
      } else {
        const saleUnitPrice = Number(item.unitPrice);
        if (!Number.isFinite(saleUnitPrice) || saleUnitPrice < 0) {
          throw new Error(
            `Cannot estimate cost for invoice item ${item.id}: invalid unit price.`,
          );
        }
        resolvedCosts.set(item.id, {
          unitCost: saleUnitPrice * 0.6,
          isEstimated: true,
        });
      }
    }

    if (resolvedCosts.get(item.id)?.isEstimated) estimatedCostItemCount += 1;
  }

  return {
    invoices,
    invoiceItems,
    resolvedCosts,
    estimatedCostItemCount,
    findCatalogPart,
  };
}

export function getInvoiceGrossProfit(
  invoice: InvoiceRow,
  items: InvoiceItemRow[],
  resolvedCosts: Map<number, ResolvedCost>,
): number {
  const sales = Number(invoice.totalAmount ?? 0);
  if (!Number.isFinite(sales)) {
    throw new Error(`Cannot calculate gross profit for invoice ${invoice.id}.`);
  }

  const cost = items.reduce((total, item) => {
    const unitCost = resolvedCosts.get(item.id)?.unitCost ?? 0;
    return total + unitCost * Number(item.quantity);
  }, 0);

  return Number((sales - cost).toFixed(2));
}

export function getItemGrossProfit(
  item: InvoiceItemRow,
  resolvedCosts: Map<number, ResolvedCost>,
): number {
  const sales = Number(item.totalPrice ?? 0);
  const cost = (resolvedCosts.get(item.id)?.unitCost ?? 0) * Number(item.quantity);
  return Number((sales - cost).toFixed(2));
}

export function getEstimatedCostItemCount(
  items: InvoiceItemRow[],
  resolvedCosts: Map<number, ResolvedCost>,
): number {
  return items.reduce(
    (count, item) => count + Number(resolvedCosts.get(item.id)?.isEstimated ?? false),
    0,
  );
}

export type FastenerDetails = {
  filterId: string;
  partNumber: string;
  description: string;
};

const fastenerPattern =
  /\b(clip|clips|retainer|retainers|rivet|rivets|fastener|fasteners|pin|pins|grommet|grommets|bolt|bolts|screw|screws|nut|nuts|washer|washers)\b/i;

export function getFastenerDetails(
  item: InvoiceItemRow,
  findCatalogPart: ReportDataset["findCatalogPart"],
): FastenerDetails | null {
  const catalogPart = findCatalogPart(item);
  const partNumber = catalogPart?.partNumber ?? item.partNumber;
  const description = catalogPart?.description ?? item.description;
  if (!fastenerPattern.test(`${partNumber} ${description}`)) return null;

  const filterId = catalogPart
    ? `part:${catalogPart.id}`
    : `value:${partNumber.trim().toLowerCase()}|${description.trim().toLowerCase()}`;

  return { filterId, partNumber, description };
}
