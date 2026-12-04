// Polish strings used only by the case form that are not (yet) in src/shared/strings-pl.
import { MISMATCH_FIELDS } from "@/shared/order";

export const formExtra = {
  caseTypeOptions: { return: "Zwrot", complaint: "Reklamacja" },
  select: "Wybierz…",
  photoDrop: "Przeciągnij zdjęcie tutaj lub wybierz plik",
  photoChoose: "Wybierz plik",
  photoRemove: "Usuń zdjęcie",
  photoFormats: "JPG, PNG lub WebP, maks. 10 MB",
  orderChecking: "Sprawdzam zamówienie…",
  orderLookupFailed: "Nie udało się sprawdzić zamówienia. Możesz wysłać sprawę bez weryfikacji.",
  orderStatus: "Status",
  orderDate: "Data zamówienia",
  orderProducts: "Liczba produktów",
  orderEarlierReturns: "Wcześniejsze zwroty",
  orderEarlierComplaints: "Wcześniejsze reklamacje",
  quantity: "szt.",
  stepsLabel: "Postęp analizy",
  mismatch: (orderValue: string) => `Zamówienie: ${orderValue}`,
  mismatchLead: "Inaczej niż w zamówieniu.",
  retryPending: "Ponawiam…",
} as const;

export type MismatchField = (typeof MISMATCH_FIELDS)[number];
