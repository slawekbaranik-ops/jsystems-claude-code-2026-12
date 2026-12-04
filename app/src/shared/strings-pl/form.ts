export const formPl = {
  title: "Nowa sprawa",
  labels: {
    caseType: "Typ sprawy",
    orderNumber: "Numer zamówienia",
    orderItem: "Produkt z zamówienia",
    equipmentCategory: "Kategoria sprzętu",
    modelText: "Nazwa / model",
    purchaseDate: "Data zakupu",
    reasonCategory: "Kategoria przyczyny",
    description: "Opis",
    descriptionRequired: "wymagane",
    photo: "Zdjęcie",
  },
  photoHint: {
    return: "pokaż, że urządzenie nie ma śladów użytkowania",
    complaint: "pokaż uszkodzenie",
  },
  submit: "Przeanalizuj sprawę",
  steps: {
    image: "Analiza zdjęcia",
    rules: "Reguły",
    jev: "Model decyzyjny",
    saving: "Uzasadnienie",
  },
  errorBanner: "Nie udało się przeanalizować zdjęcia. Spróbuj ponownie.",
  retry: "Spróbuj ponownie",
  warningNoOrder: "Brak numeru zamówienia – dane nie zostały zweryfikowane w systemie zamówień",
} as const;
