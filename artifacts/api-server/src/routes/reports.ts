import { Router, type IRouter } from "express";
import {
  GetReportDrilldownQueryParams,
  GetReportDrilldownResponse,
} from "@workspace/api-zod";
import {
  getEstimatedCostItemCount,
  getFastenerDetails,
  getInvoiceGrossProfit,
  getItemGrossProfit,
  loadReportDataset,
} from "../lib/report-data";

const router: IRouter = Router();
const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

type UsageAccumulator = {
  invoiceCount: number;
  grossProfit: number;
};

function addUsage(
  map: Map<string, UsageAccumulator>,
  key: string,
  grossProfit: number,
) {
  const existing = map.get(key) ?? { invoiceCount: 0, grossProfit: 0 };
  map.set(key, {
    invoiceCount: existing.invoiceCount + 1,
    grossProfit: existing.grossProfit + grossProfit,
  });
}

function formatUsage(map: Map<string, UsageAccumulator>) {
  return Array.from(map.entries())
    .map(([name, data]) => ({
      name,
      invoiceCount: data.invoiceCount,
      grossProfit: data.grossProfit.toFixed(2),
    }))
    .sort((a, b) => Number(b.grossProfit) - Number(a.grossProfit));
}

router.get("/reports", async (_req, res): Promise<void> => {
  const {
    invoices,
    invoiceItems,
    resolvedCosts,
    estimatedCostItemCount,
    findCatalogPart,
  } = await loadReportDataset();

  const invoiceItemsById = new Map<number, typeof invoiceItems>();
  for (const item of invoiceItems) {
    const items = invoiceItemsById.get(item.invoiceId) ?? [];
    items.push(item);
    invoiceItemsById.set(item.invoiceId, items);
  }

  const technicianUsage = new Map<string, UsageAccumulator>();
  const insuranceUsage = new Map<string, UsageAccumulator>();
  const monthlyGrossProfit = new Map<string, UsageAccumulator>();
  const yearlyGrossProfit = new Map<string, UsageAccumulator>();
  const grossProfitByInvoice = new Map<number, number>();

  for (const invoice of invoices) {
    const sales = Number(invoice.totalAmount ?? 0);
    if (!Number.isFinite(sales)) {
      throw new Error(`Cannot calculate gross profit for invoice ${invoice.id}.`);
    }
    const grossProfit = getInvoiceGrossProfit(
      invoice,
      invoiceItemsById.get(invoice.id) ?? [],
      resolvedCosts,
    );
    grossProfitByInvoice.set(invoice.id, grossProfit);

    addUsage(technicianUsage, invoice.techName || "Unknown", grossProfit);
    addUsage(
      insuranceUsage,
      invoice.insuranceCompany || "Unknown",
      grossProfit,
    );

    const [year, month] = invoice.date.split("-");
    if (year) addUsage(yearlyGrossProfit, year, grossProfit);
    if (year && month) {
      addUsage(monthlyGrossProfit, `${year}-${month}`, grossProfit);
    }
  }

  const formatGrossProfitRows = (map: Map<string, UsageAccumulator>) =>
    Array.from(map.entries())
      .map(([period, data]) => {
        const [year, month] = period.split("-");
        const label = month
          ? `${monthNames[Number(month) - 1] ?? month} ${year}`
          : period;

        return {
          period,
          label,
          invoiceCount: data.invoiceCount,
          grossProfit: data.grossProfit.toFixed(2),
        };
      })
      .sort((a, b) => b.period.localeCompare(a.period));

  const clipUsage = new Map<
    string,
    {
      partNumber: string;
      description: string;
      quantity: number;
      invoiceIds: Set<number>;
      grossProfit: number;
    }
  >();

  for (const item of invoiceItems) {
    const fastener = getFastenerDetails(item, findCatalogPart);
    if (!fastener) continue;

    const { filterId: key, partNumber, description } = fastener;
    const existing = clipUsage.get(key) ?? {
      partNumber,
      description,
      quantity: 0,
      invoiceIds: new Set<number>(),
      grossProfit: 0,
    };

    const grossProfit = getItemGrossProfit(item, resolvedCosts);
    existing.quantity += Number(item.quantity ?? 0);
    existing.invoiceIds.add(item.invoiceId);
    existing.grossProfit += grossProfit;
    clipUsage.set(key, existing);
  }

  res.json({
    totalInvoices: invoices.length,
    totalGrossProfit: Array.from(grossProfitByInvoice.values())
      .reduce((sum, grossProfit) => sum + grossProfit, 0)
      .toFixed(2),
    estimatedCostItemCount,
    technicianUsage: formatUsage(technicianUsage),
    monthlyGrossProfit: formatGrossProfitRows(monthlyGrossProfit),
    yearlyGrossProfit: formatGrossProfitRows(yearlyGrossProfit),
    insuranceUsage: formatUsage(insuranceUsage),
    clipUsage: Array.from(clipUsage.values())
      .map((clip) => ({
        partNumber: clip.partNumber,
        description: clip.description,
        quantity: clip.quantity,
        invoiceCount: clip.invoiceIds.size,
        grossProfit: clip.grossProfit.toFixed(2),
      }))
      .sort(
        (a, b) =>
          b.quantity - a.quantity ||
          Number(b.grossProfit) - Number(a.grossProfit),
      ),
  });
});

router.get("/reports/drilldown", async (req, res): Promise<void> => {
  const parsed = GetReportDrilldownQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { reportId, level, year, month, day } = parsed.data;
  const filterId = parsed.data.filterId || null;
  const hasPeriodShape =
    (level === "year" && !year && !month && !day) ||
    (level === "month" && Boolean(year) && !month && !day) ||
    (level === "day" && Boolean(year && month) && !day) ||
    (level === "invoices" && Boolean(year && month && day));
  const dayDate = day ? new Date(`${day}T00:00:00.000Z`) : null;
  const dayIsValid =
    !day ||
    (dayDate != null &&
      !Number.isNaN(dayDate.getTime()) &&
      dayDate.toISOString().slice(0, 10) === day);
  const dayMatchesSelection =
    !day ||
    (day.slice(0, 4) === year && day.slice(5, 7) === month);

  if (
    !hasPeriodShape ||
    !dayIsValid ||
    !dayMatchesSelection ||
    (reportId === "gross-profit" && filterId)
  ) {
    res.status(400).json({ error: "Invalid report level or date selection." });
    return;
  }

  const dataset = await loadReportDataset();
  const {
    invoices,
    invoiceItems,
    resolvedCosts,
    findCatalogPart,
  } = dataset;

  const invoiceItemsById = new Map<number, typeof invoiceItems>();
  for (const item of invoiceItems) {
    const items = invoiceItemsById.get(item.invoiceId) ?? [];
    items.push(item);
    invoiceItemsById.set(item.invoiceId, items);
  }

  const filterLabels = new Map<string, string>();
  if (reportId === "technician-usage") {
    for (const invoice of invoices) {
      const technician = invoice.techName.trim() || "Unknown";
      filterLabels.set(technician, technician);
    }
  } else if (reportId === "insurance-usage") {
    for (const invoice of invoices) {
      const company = invoice.insuranceCompany.trim() || "Unknown";
      filterLabels.set(company, company);
    }
  } else if (reportId === "fastener-usage") {
    for (const item of invoiceItems) {
      const fastener = getFastenerDetails(item, findCatalogPart);
      if (fastener) {
        filterLabels.set(
          fastener.filterId,
          `${fastener.partNumber} — ${fastener.description}`,
        );
      }
    }
  }

  const filterOptions = Array.from(filterLabels.entries())
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label));

  type ReportRecord = {
    invoice: (typeof invoices)[number];
    grossProfit: number;
    quantity: number;
    estimatedCostItemCount: number;
    itemSummary: string | null;
  };

  const records: ReportRecord[] = [];
  let estimatedCostItemCount = 0;

  for (const invoice of invoices) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(invoice.date)) continue;
    if (year && !invoice.date.startsWith(`${year}-`)) continue;
    if (month && !invoice.date.startsWith(`${year}-${month}-`)) continue;
    if (day && invoice.date !== day) continue;

    const items = invoiceItemsById.get(invoice.id) ?? [];
    let grossProfit = 0;
    let quantity = 0;
    let estimatedCount = 0;
    let itemSummary: string | null = null;

    if (reportId === "technician-usage") {
      const technician = invoice.techName.trim() || "Unknown";
      if (filterId && technician !== filterId) continue;
      grossProfit = getInvoiceGrossProfit(invoice, items, resolvedCosts);
      estimatedCount = getEstimatedCostItemCount(items, resolvedCosts);
    } else if (reportId === "insurance-usage") {
      const company = invoice.insuranceCompany.trim() || "Unknown";
      if (filterId && company !== filterId) continue;
      grossProfit = getInvoiceGrossProfit(invoice, items, resolvedCosts);
      estimatedCount = getEstimatedCostItemCount(items, resolvedCosts);
    } else if (reportId === "gross-profit") {
      grossProfit = getInvoiceGrossProfit(invoice, items, resolvedCosts);
      estimatedCount = getEstimatedCostItemCount(items, resolvedCosts);
    } else {
      const matchingFasteners = items.flatMap((item) => {
        const details = getFastenerDetails(item, findCatalogPart);
        if (!details || (filterId && details.filterId !== filterId)) return [];
        return [{ item, details }];
      });
      if (matchingFasteners.length === 0) continue;

      const quantitiesByPart = new Map<string, number>();
      for (const { item, details } of matchingFasteners) {
        grossProfit += getItemGrossProfit(item, resolvedCosts);
        quantity += Number(item.quantity ?? 0);
        estimatedCount += Number(resolvedCosts.get(item.id)?.isEstimated ?? false);
        quantitiesByPart.set(
          details.filterId,
          (quantitiesByPart.get(details.filterId) ?? 0) +
            Number(item.quantity ?? 0),
        );
      }

      itemSummary = Array.from(quantitiesByPart.entries())
        .map(([id, usedQuantity]) => {
          const label = filterLabels.get(id) ?? id;
          return `${label} × ${usedQuantity}`;
        })
        .join("; ");
    }

    estimatedCostItemCount += estimatedCount;
    records.push({
      invoice,
      grossProfit: Number(grossProfit.toFixed(2)),
      quantity,
      estimatedCostItemCount: estimatedCount,
      itemSummary,
    });
  }

  if (level === "invoices") {
    const rows = records
      .sort((a, b) => b.invoice.id - a.invoice.id)
      .map(({ invoice, grossProfit, quantity, estimatedCostItemCount: estimatedCount, itemSummary }) => ({
        key: String(invoice.id),
        label: invoice.invoiceNumber || `Invoice ${invoice.id}`,
        invoiceCount: 1,
        grossProfit: grossProfit.toFixed(2),
        quantity,
        estimatedCostItemCount: estimatedCount,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        roNumber: invoice.roNumber,
        date: invoice.date,
        technician: invoice.techName.trim() || "Unknown",
        insuranceCompany: invoice.insuranceCompany.trim() || "Unknown",
        vehicle: [invoice.vehicleYear, invoice.vehicleMake, invoice.vehicleModel]
          .filter(Boolean)
          .join(" "),
        invoiceTotal: invoice.totalAmount ?? "0",
        itemSummary,
      }));

    res.json(
      GetReportDrilldownResponse.parse({
        reportId,
        level,
        year: year ?? null,
        month: month ?? null,
        day: day ?? null,
        filterId,
        filterOptions,
        estimatedCostItemCount,
        rows,
      }),
    );
    return;
  }

  type PeriodBucket = {
    key: string;
    label: string;
    invoiceCount: number;
    grossProfit: number;
    quantity: number;
    estimatedCostItemCount: number;
  };
  const buckets = new Map<string, PeriodBucket>();

  for (const record of records) {
    const date = record.invoice.date;
    const key =
      level === "year"
        ? date.slice(0, 4)
        : level === "month"
          ? date.slice(5, 7)
          : date;
    const label =
      level === "year"
        ? key
        : level === "month"
          ? monthNames[Number(key) - 1] ?? key
          : new Intl.DateTimeFormat("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
              timeZone: "UTC",
            }).format(new Date(`${key}T12:00:00Z`));
    const bucket = buckets.get(key) ?? {
      key,
      label,
      invoiceCount: 0,
      grossProfit: 0,
      quantity: 0,
      estimatedCostItemCount: 0,
    };

    bucket.invoiceCount += 1;
    bucket.grossProfit += record.grossProfit;
    bucket.quantity += record.quantity;
    bucket.estimatedCostItemCount += record.estimatedCostItemCount;
    buckets.set(key, bucket);
  }

  const rows = Array.from(buckets.values())
    .sort((a, b) =>
      level === "year"
        ? b.key.localeCompare(a.key)
        : a.key.localeCompare(b.key),
    )
    .map((bucket) => ({
      ...bucket,
      grossProfit: bucket.grossProfit.toFixed(2),
      invoiceId: null,
      invoiceNumber: null,
      roNumber: null,
      date: null,
      technician: null,
      insuranceCompany: null,
      vehicle: null,
      invoiceTotal: null,
      itemSummary: null,
    }));

  res.json(
    GetReportDrilldownResponse.parse({
      reportId,
      level,
      year: year ?? null,
      month: month ?? null,
      day: day ?? null,
      filterId,
      filterOptions,
      estimatedCostItemCount,
      rows,
    }),
  );
});

export default router;
