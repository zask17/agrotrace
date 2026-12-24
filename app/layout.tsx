import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AGROTRACE — Ketertelusuran Agribisnis",
  description:
    "Lacak asal bahan baku, proses produksi, dan distribusi produk agribisnis melalui QR Code.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
