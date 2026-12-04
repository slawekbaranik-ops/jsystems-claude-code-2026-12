"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { common } from "@/shared/strings-pl";

const NAV = [
  { href: "/", label: common.nav.newCase },
  { href: "/cases", label: common.nav.cases },
];

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function TopBar({ businessDate }: { businessDate: string }) {
  const pathname = usePathname();
  return (
    <header className="border-b border-border bg-background">
      <div className="mx-auto flex w-full max-w-[1280px] items-center gap-8 px-6 py-4">
        <Link href="/" aria-label={common.appName} className="shrink-0">
          <Image src="/logo.svg" alt="JSystems" width={230} height={72} unoptimized priority className="h-12 w-auto" />
        </Link>
        <nav aria-label="Nawigacja główna" className="flex items-center gap-6">
          {NAV.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "text-[18px] transition-colors hover:text-brand",
                  active ? "font-bold text-brand" : "font-medium text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <p className="ml-auto text-sm font-medium text-muted-foreground">{common.businessDate(businessDate)}</p>
      </div>
    </header>
  );
}
