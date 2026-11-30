export const REPORT_DEFINITIONS = [
  {
    id: "technician-usage",
    title: "Technician Usage",
    description: "Filter by technician, then drill through years, months, days, and invoices.",
  },
  {
    id: "gross-profit",
    title: "Gross Profit",
    description: "Track gross profit by year, month, day, and invoice.",
  },
  {
    id: "insurance-usage",
    title: "Insurance Company Usage",
    description: "Filter by insurer, then drill through years, months, days, and invoices.",
  },
  {
    id: "fastener-usage",
    title: "Fastener Usage",
    description: "Filter a fastener to track quantities and matching invoices over time.",
  },
] as const;

export type ReportId = (typeof REPORT_DEFINITIONS)[number]["id"];