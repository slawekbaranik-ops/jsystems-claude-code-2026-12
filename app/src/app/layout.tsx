import type { Metadata } from "next";
import { connection } from "next/server";
import { Poppins } from "next/font/google";
import { TopBar } from "@/components/layout/TopBar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getConfig } from "@/server/config";
import { common } from "@/shared/strings-pl";
import "./globals.css";

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "700", "800"],
  display: "swap",
  fallback: ["Arial", "sans-serif"],
});

export const metadata: Metadata = {
  title: common.appName,
  icons: { icon: "/favicon.png" },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The business date comes from the environment at request time, never at build time.
  await connection();
  const { businessDate } = getConfig();
  return (
    <html lang="pl" className={`${poppins.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <TooltipProvider>
          <TopBar businessDate={businessDate} />
          <main className="mx-auto w-full max-w-[1280px] flex-1 px-6 py-8">{children}</main>
        </TooltipProvider>
        <Toaster />
      </body>
    </html>
  );
}
