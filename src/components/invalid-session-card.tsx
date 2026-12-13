import { AlertTriangle } from "lucide-react";
import { LogoutButton } from "@/components/logout-button";

export function InvalidSessionCard() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">
          Sesi Tidak Aktif
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Akun Anda mungkin telah dinonaktifkan atau sesi tidak lagi valid.
          Silakan keluar dan login kembali.
        </p>
        <div className="mt-6 flex justify-center">
          <LogoutButton label="Kembali ke Login" />
        </div>
      </div>
    </main>
  );
}

