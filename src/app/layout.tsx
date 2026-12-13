import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Task List Per Divisi & Dashboard SPV",
  description:
    "Aplikasi manajemen tugas operasional per divisi berbasis peran Leader/SPV dan Staff.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}

