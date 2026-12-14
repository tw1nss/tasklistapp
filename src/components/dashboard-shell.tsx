"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  Boxes,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Database,
  LayoutDashboard,
  Menu,
  PackageSearch,
  Repeat,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { LogoutButton } from "@/components/logout-button";
import { ThemeToggle } from "@/components/theme-provider";
import { formatRoleLabel, type UserRole } from "@/lib/constants";

export interface DashboardShellUser {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  divisionId: string;
  divisionName: string;
  divisiAkses: string | null;
}

interface DashboardShellProps {
  user: DashboardShellUser;
  children: ReactNode;
}

interface NavItem {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
  allDivisionsOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Tugas", href: "/dashboard/tasks", icon: ClipboardList },
  { label: "Tugas DCC", href: "/dashboard/dcc/tasks", icon: Boxes },
  { label: "Template Rutin", href: "/dashboard/templates", icon: Repeat },
  { label: "User", href: "/dashboard/users", icon: Users },
  {
    label: "Divisi",
    href: "/dashboard/divisions",
    icon: Building2,
    allDivisionsOnly: true,
  },
  { label: "Rekap", href: "/dashboard/reports", icon: BarChart3 },
  { label: "Log", href: "/dashboard/logs", icon: Activity },
];

const DCC_NAV_ITEMS: NavItem[] = [
  {
    label: "Stock Update Onhand",
    href: "/dashboard/dcc/stock-onhand",
    icon: PackageSearch,
  },
  {
    label: "Master Data DCC",
    href: "/dashboard/dcc/masters",
    icon: Database,
  },
  {
    label: "Pengaturan Superset",
    href: "/dashboard/dcc/settings",
    icon: Settings2,
  },
];

export function DashboardShell({ user, children }: DashboardShellProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAllDivisions = user.divisiAkses === "ALL";
  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.allDivisionsOnly || isAllDivisions
  );

  function isActive(href: string): boolean {
    if (href === "/dashboard") {
      return pathname === "/dashboard";
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <Link
          href="/dashboard"
          className="flex items-center gap-3"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <ClipboardCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              Task List SPV
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              Kontrol Operasional
            </p>
          </div>
        </Link>
        <div className="flex items-center gap-1.5">
          <ThemeToggle className="hidden lg:inline-flex" />
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup menu navigasi"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <p className="px-3.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Operasional
        </p>
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                active
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                  : "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-slate-400 dark:text-slate-500"
                }`}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <div className="pt-4">
          <p className="px-3.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            DCC / Inventory
          </p>
          <div className="space-y-1">
            {DCC_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                    active
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </nav>

      <div className="border-t border-slate-200 p-4 dark:border-slate-800">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/70">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>{formatRoleLabel(user.role)}</span>
          </div>
          <p className="mt-1 truncate text-sm font-bold text-slate-900 dark:text-slate-100">
            {user.name}
          </p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            @{user.username} • {user.divisionName}
          </p>
          <p className="mt-1 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Akses:{" "}
            {isAllDivisions ? "ALL (Semua Divisi)" : user.divisionName}
          </p>
        </div>

        <div className="mt-3 space-y-2">
          <Link
            href="/my-tasks"
            onClick={() => setMobileMenuOpen(false)}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <ClipboardList className="h-4 w-4" />
            <span>Tampilan /my-tasks</span>
          </Link>
          <LogoutButton className="w-full" />
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh w-full overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Topbar */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Dashboard Leader/SPV
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {user.divisionName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              {isAllDivisions ? "ALL" : user.divisionName}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}

