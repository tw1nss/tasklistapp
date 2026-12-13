import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { getAuthenticatedUser } from "@/lib/session";
import { DivisionsClient } from "./divisions-client";

export const dynamic = "force-dynamic";

export default async function DashboardDivisionsPage() {
  const user = await getAuthenticatedUser();

  if (!user || user.divisiAkses !== "ALL") {
    return (
      <section className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">
          Akses Dibatasi (403)
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Halaman Manajemen Divisi hanya dapat diakses oleh Leader/SPV dengan
          cakupan akses <span className="font-semibold">ALL</span>.
        </p>
        <div className="mt-6">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Dashboard</span>
          </Link>
        </div>
      </section>
    );
  }

  return <DivisionsClient />;
}

