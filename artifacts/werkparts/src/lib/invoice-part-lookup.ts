import type { CrossReference, Part } from "@workspace/api-client-react";

export const DEFAULT_CUSTOMER_MARKUP_PERCENT = 40;

const normalizePartNumber = (value: string) => value.trim().toLowerCase();

export const getCustomerPrice = (
  part: Pick<Part, "priceEach">,
  markupPercent = DEFAULT_CUSTOMER_MARKUP_PERCENT,
): string => {
  if (part.priceEach == null || part.priceEach.trim() === "") return "";

  const priceEach = Number(part.priceEach);
  if (
    !Number.isFinite(priceEach) ||
    !Number.isFinite(markupPercent) ||
    priceEach < 0 ||
    markupPercent < 0
  ) {
    return "";
  }

  return (priceEach * (1 + markupPercent / 100)).toFixed(2);
};

export const getCostFromCustomerPrice = (
  customerPrice: number,
  markupPercent = DEFAULT_CUSTOMER_MARKUP_PERCENT,
): string | null => {
  const multiplier = 1 + markupPercent / 100;
  if (
    !Number.isFinite(customerPrice) ||
    !Number.isFinite(multiplier) ||
    customerPrice < 0 ||
    multiplier <= 0
  ) {
    return null;
  }
  return (customerPrice / multiplier).toFixed(4);
};

export const findInvoicePart = (
  partNumber: string,
  parts: readonly Part[] | undefined,
  crossReferences: readonly CrossReference[] | undefined,
): Part | undefined => {
  const normalizedPartNumber = normalizePartNumber(partNumber);
  if (!normalizedPartNumber || !parts) return undefined;

  const directMatch = parts.find(
    (part) => normalizePartNumber(part.partNumber) === normalizedPartNumber,
  );
  if (directMatch) return directMatch;

  const crossReference = crossReferences?.find(
    (reference) => normalizePartNumber(reference.referenceNumber) === normalizedPartNumber,
  );

  return crossReference
    ? parts.find((part) => part.id === crossReference.partId)
    : undefined;
};