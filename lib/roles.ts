import type { Role } from "@/lib/database.types";

export const roleLabels: Record<Role, string> = {
  farmer: "Petani",
  distributor: "Distributor",
  consumer: "Konsumen",
  admin: "Admin",
};

export const roleDescriptions: Record<Role, string> = {
  farmer: "Kelola profil lahan, batch panen, dan permintaan pengiriman.",
  distributor: "Kelola layanan angkut dan checkpoint pengiriman.",
  consumer: "Lacak asal produk, simpan batch, dan beri ulasan.",
  admin: "Verifikasi pengguna, audit batch, dan moderasi aktivitas.",
};
