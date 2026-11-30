import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, Printer } from "lucide-react";
import { Link, useRoute } from "wouter";
import {
  getGetReportDrilldownQueryKey,
  useGetReportDrilldown,
  type GetReportDrilldownParams,
  type ReportDrilldownRow,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/utils";
import { REPORT_DEFINITIONS, type ReportId } from "@/lib/report-definitions";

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

function formatDay(day: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}

function NoRows({ colSpan, message }: { colSpan: number; message: string }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="py-10 text-center text-muted-foreground">
        {message}
      </TableCell>
    </TableRow>
  );
}

function PeriodTable({
  reportId,
  level,
  rows,
  onSelect,
}: {
  reportId: ReportId;
  level: "year" | "month" | "day";
  rows: ReportDrilldownRow[];
  onSelect: (row: ReportDrilldownRow) => void;
}) {
  const isFastener = reportId === "fastener-usage";
  const periodLabel = level === "year" ? "Year" : level === "month" ? "Month" : "Day";
  const columnCount = isFastener ? 4 : 3;

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{periodLabel}</TableHead>
            {isFastener && <TableHead className="text-right">Qty Used</TableHead>}
            <TableHead className="text-right">Invoices</TableHead>
            <TableHead className="text-right">Gross Profit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <NoRows colSpan={columnCount} message="No invoice data for this period." />
          ) : (
            rows.map((row) => (
              <TableRow key={row.key} className="hover:bg-muted/40">
                <TableCell>
                  <button
                    type="button"
                    onClick={() => onSelect(row)}
                    className="inline-flex items-center gap-2 rounded-sm font-bold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {row.label}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </TableCell>
                {isFastener && (
                  <TableCell className="text-right font-mono font-bold">
                    {row.quantity}
                  </TableCell>
                )}
                <TableCell className="text-right font-mono">{row.invoiceCount}</TableCell>
                <TableCell className="text-right font-mono font-bold">
                  {formatCurrency(row.grossProfit)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}

function InvoiceTable({
  reportId,
  rows,
}: {
  reportId: ReportId;
  rows: ReportDrilldownRow[];
}) {
  const isFastener = reportId === "fastener-usage";
  const columnCount = isFastener ? 6 : 7;

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Invoice</TableHead>
            <TableHead>Date</TableHead>
            <TableHead>RO</TableHead>
            {!isFastener && <TableHead>Technician</TableHead>}
            {!isFastener && <TableHead>Insurance Company</TableHead>}
            {isFastener && <TableHead>Fasteners Used</TableHead>}
            {isFastener && <TableHead className="text-right">Qty</TableHead>}
            {!isFastener && <TableHead className="text-right">Invoice Total</TableHead>}
            <TableHead className="text-right">Gross Profit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <NoRows colSpan={columnCount} message="No invoices found for this day." />
          ) : (
            rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell className="font-bold">
                  {row.invoiceId != null ? (
                    <Link
                      href={`/invoices/${row.invoiceId}`}
                      className="text-primary hover:underline"
                    >
                      {row.invoiceNumber ?? row.label}
                    </Link>
                  ) : (
                    row.label
                  )}
                </TableCell>
                <TableCell>{row.date ? formatDay(row.date) : "—"}</TableCell>
                <TableCell className="font-mono">{row.roNumber ?? "—"}</TableCell>
                {!isFastener && <TableCell>{row.technician ?? "Unknown"}</TableCell>}
                {!isFastener && <TableCell>{row.insuranceCompany ?? "Unknown"}</TableCell>}
                {isFastener && (
                  <TableCell className="min-w-64 whitespace-normal">
                    {row.itemSummary ?? "—"}
                  </TableCell>
                )}
                {isFastener && (
                  <TableCell className="text-right font-mono">{row.quantity}</TableCell>
                )}
                {!isFastener && (
                  <TableCell className="text-right font-mono">
                    {formatCurrency(row.invoiceTotal ?? "0")}
                  </TableCell>
                )}
                <TableCell className="text-right font-mono font-bold">
                  {formatCurrency(row.grossProfit)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}

export default function ReportDetail() {
  const [, params] = useRoute("/reports/:reportId");
  const reportId = params?.reportId;
  const report = REPORT_DEFINITIONS.find((definition) => definition.id === reportId);
  const safeReportId = report?.id ?? "gross-profit";

  const [year, setYear] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [filterId, setFilterId] = useState("");

  useEffect(() => {
    setYear(null);
    setMonth(null);
    setDay(null);
    setFilterId("");
  }, [reportId]);

  const level: GetReportDrilldownParams["level"] = day
    ? "invoices"
    : month
      ? "day"
      : year
        ? "month"
        : "year";
  const queryParams: GetReportDrilldownParams = {
    reportId: safeReportId,
    level,
    ...(year ? { year } : {}),
    ...(month ? { month } : {}),
    ...(day ? { day } : {}),
    ...(filterId ? { filterId } : {}),
  };
  const {
    data: drilldown,
    isLoading,
    isError,
  } = useGetReportDrilldown(queryParams, {
    query: {
      enabled: Boolean(report),
      queryKey: getGetReportDrilldownQueryKey(queryParams),
    },
  });

  if (!report) {
    return (
      <div className="p-8 max-w-5xl mx-auto w-full">
        <Card>
          <CardContent className="py-12 text-center">Report not found.</CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return <div className="p-8 font-bold uppercase tracking-wider animate-pulse">Loading report...</div>;
  }

  if (isError || !drilldown) {
    return (
      <div className="p-8 max-w-5xl mx-auto w-full space-y-5">
        <Link href="/reports" className="no-print inline-flex items-center gap-2 text-sm font-bold uppercase text-primary">
          <ArrowLeft className="h-4 w-4" /> Back to reports
        </Link>
        <Card>
          <CardContent className="py-12 text-center">
            Unable to load this report. Refresh and try again.
          </CardContent>
        </Card>
      </div>
    );
  }

  const activeFilterLabel =
    drilldown.filterOptions.find((option) => option.id === filterId)?.label ?? "";
  const periodLabel =
    level === "year"
      ? "Yearly overview"
      : level === "month"
        ? `Months in ${year}`
        : level === "day"
          ? `Days in ${monthNames[Number(month) - 1]} ${year}`
          : `Invoices for ${day ? formatDay(day) : ""}`;

  const handleSelectPeriod = (row: ReportDrilldownRow) => {
    if (level === "year") {
      setYear(row.key);
      setMonth(null);
      setDay(null);
    } else if (level === "month") {
      setMonth(row.key);
      setDay(null);
    } else if (level === "day") {
      setDay(row.key);
    }
  };

  const resetToYears = () => {
    setYear(null);
    setMonth(null);
    setDay(null);
  };
  const resetToMonths = () => {
    setMonth(null);
    setDay(null);
  };
  const resetToDays = () => setDay(null);

  return (
    <div className="report-print-area print-container mx-auto w-full max-w-6xl space-y-6 p-8">
      <div className="no-print flex items-center justify-between gap-4">
        <Link
          href="/reports"
          className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> All Reports
        </Link>
        <Button type="button" onClick={() => window.print()} className="gap-2">
          <Printer className="h-4 w-4" /> Print Report
        </Button>
      </div>

      <header className="border-b-2 border-primary pb-5">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-primary">Hardware Pit Report</p>
        <h1 className="mt-2 text-3xl font-black uppercase tracking-tight">{report.title}</h1>
        <p className="mt-2 text-muted-foreground">{report.description}</p>
        <p className="mt-2 text-sm font-bold text-foreground">
          {periodLabel}
          {activeFilterLabel ? ` · ${activeFilterLabel}` : ""}
        </p>
      </header>

      <nav aria-label="Report navigation" className="no-print flex flex-wrap items-center gap-1">
        <Button type="button" variant="ghost" size="sm" onClick={resetToYears}>
          Years
        </Button>
        {year && (
          <>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
            <Button type="button" variant="ghost" size="sm" onClick={resetToMonths}>
              {year}
            </Button>
          </>
        )}
        {month && (
          <>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
            <Button type="button" variant="ghost" size="sm" onClick={resetToDays}>
              {monthNames[Number(month) - 1]}
            </Button>
          </>
        )}
        {day && (
          <>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
            <span className="px-2 text-sm font-bold">{formatDay(day)}</span>
          </>
        )}
      </nav>

      {report.id !== "gross-profit" && (
        <div className="no-print max-w-xl space-y-2">
          <label htmlFor="report-filter" className="text-xs font-bold uppercase tracking-wider">
            {report.id === "technician-usage"
              ? "Technician"
              : report.id === "insurance-usage"
                ? "Insurance Company"
                : "Fastener"}
          </label>
          <select
            id="report-filter"
            value={filterId}
            onChange={(event) => {
              setFilterId(event.target.value);
              resetToYears();
            }}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">
              {report.id === "technician-usage"
                ? "All technicians"
                : report.id === "insurance-usage"
                  ? "All insurance companies"
                  : "All fasteners"}
            </option>
            {drilldown.filterOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {drilldown.estimatedCostItemCount > 0 && (
        <p role="note" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          Gross profit uses estimated costs for {drilldown.estimatedCostItemCount} historical
          line items in this view.
        </p>
      )}

      <Card className="report-card overflow-hidden">
        {level === "invoices" ? (
          <InvoiceTable reportId={report.id} rows={drilldown.rows} />
        ) : (
          <PeriodTable
            reportId={report.id}
            level={level}
            rows={drilldown.rows}
            onSelect={handleSelectPeriod}
          />
        )}
      </Card>

      <p className="hidden print:block pt-4 text-xs text-gray-500">
        Generated {new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date())}
      </p>
    </div>
  );
}
