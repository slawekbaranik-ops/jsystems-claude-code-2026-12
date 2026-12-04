export const common = {
  appName: "Hardware Service Decision Copilot",
  nav: {
    newCase: "Nowa sprawa",
    cases: "Sprawy",
    analytics: "Analityka",
    overrideStats: "Statystyki nadpisań",
  },
  businessDate: (date: string) => `Data robocza: ${date}`,
} as const;
