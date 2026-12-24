"use client";

import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  BadgeCheck,
  Bell,
  Boxes,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCheck,
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  Clock3,
  Cloud,
  FileCheck2,
  Filter,
  Leaf,
  LogOut,
  MapPin,
  Menu,
  Package,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  Sprout,
  Star,
  Truck,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import Image from "next/image";
import type { FormEvent, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ApprovalStatus,
  Batch,
  Profile,
  Review,
  Role,
  Shipment,
} from "@/lib/database.types";
import { roleDescriptions, roleLabels } from "@/lib/roles";
import { canManageDistribution, canManageSupplyChain, canManageUsers } from "@/lib/permissions";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import QrScanner from "@/components/qr-scanner";
import QRCode from "qrcode";

type View =
  | "overview"
  | "batches"
  | "new-batch"
  | "trace"
  | "saved"
  | "shipments"
  | "services"
  | "reviews"
  | "verification"
  | "user-management"
  | "profile";

const viewTitles: Record<View, string> = {
  overview: "Ringkasan",
  batches: "Batch produk",
  "new-batch": "Tambah batch",
  trace: "Lacak produk",
  saved: "Produk tersimpan",
  shipments: "Pengiriman",
  services: "Layanan angkut",
  reviews: "Ulasan konsumen",
  verification: "Verifikasi pengguna",
  "user-management": "Manajemen pengguna",
  profile: "Profil & lahan",
};

const roleNavigation: Record<Role, { id: View; label: string; icon: typeof Package }[]> = {
  farmer: [
    { id: "overview", label: "Ringkasan", icon: Activity },
    { id: "batches", label: "Batch panen", icon: Boxes },
    { id: "new-batch", label: "Input batch", icon: Plus },
    { id: "shipments", label: "Pengiriman", icon: Truck },
    { id: "profile", label: "Profil & lahan", icon: Warehouse },
  ],
  distributor: [
    { id: "overview", label: "Ringkasan", icon: Activity },
    { id: "services", label: "Layanan angkut", icon: Truck },
    { id: "shipments", label: "Pengiriman", icon: Boxes },
    { id: "profile", label: "Profil armada", icon: Warehouse },
  ],
  consumer: [
    { id: "overview", label: "Ringkasan", icon: Activity },
    { id: "trace", label: "Scan & lacak", icon: QrCode },
    { id: "batches", label: "Jelajahi produk", icon: Leaf },
    { id: "saved", label: "Produk tersimpan", icon: Bookmark },
    { id: "reviews", label: "Ulasan saya", icon: Star },
    { id: "profile", label: "Akun saya", icon: Users },
  ],
  admin: [
    { id: "overview", label: "Ringkasan", icon: Activity },
    { id: "verification", label: "Verifikasi akun", icon: ClipboardCheck },
    { id: "user-management", label: "Manajemen pengguna", icon: Users },
    { id: "batches", label: "Audit batch", icon: Boxes },
    { id: "shipments", label: "Pengiriman", icon: Truck },
    { id: "reviews", label: "Moderasi ulasan", icon: Star },
  ],
};

const statusClass: Record<string, string> = {
  Terverifikasi: "success",
  "Menunggu verifikasi": "warning",
  "Dalam distribusi": "info",
  Dibekukan: "danger",
  "Menunggu penawaran": "warning",
  "Dalam perjalanan": "info",
  Tiba: "success",
  pending: "warning",
  approved: "success",
  rejected: "danger",
  suspended: "danger",
};

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "AT";
}

function formatDate(value: string | null) {
  if (!value) return "Belum dicatat";
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function readableError(error: { message: string }) {
  if (error.message.includes("Invalid API key")) return "Kunci Supabase tidak valid. Periksa file .env.local.";
  if (error.message.includes("Failed to fetch")) return "Supabase tidak dapat dijangkau. Periksa URL dan koneksi internet.";
  return error.message;
}

function isRole(value: string): value is Role {
  return value === "farmer" || value === "distributor" || value === "consumer" || value === "admin";
}

function isApprovalStatus(value: string): value is ApprovalStatus {
  return value === "pending" || value === "approved" || value === "rejected" || value === "suspended";
}

export default function AgrotraceApp() {
  const supabase = getSupabaseBrowserClient();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userId, setUserId] = useState("");
  const [view, setView] = useState<View>("overview");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [pendingProfiles, setPendingProfiles] = useState<Profile[]>([]);
  const [allProfiles, setAllProfiles] = useState<Profile[]>([]);
  const [savedBatchIds, setSavedBatchIds] = useState<string[]>([]);
  const [scanHistory, setScanHistory] = useState<{ batch_id: string | null; scanned_at: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [traceQuery, setTraceQuery] = useState("");
  const [traceBatch, setTraceBatch] = useState<Batch | null>(null);
  const [traceEvents, setTraceEvents] = useState<import("@/lib/database.types").TraceEvent[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [authRole, setAuthRole] = useState<Exclude<Role, "admin">>("consumer");
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase || !profile) return;
    setError("");

    const batchQuery = profile.role === "consumer"
      ? supabase.from("batches").select("*").eq("is_public", true).order("created_at", { ascending: false })
      : supabase.from("batches").select("*").order("created_at", { ascending: false });
    const [batchResult, shipmentResult] = await Promise.all([
      batchQuery,
      profile.role === "consumer"
        ? Promise.resolve({ data: [], error: null })
        : supabase.from("shipments").select("*").order("requested_at", { ascending: false }),
    ]);

    if (batchResult.error) setError(readableError(batchResult.error));
    else setBatches(batchResult.data ?? []);
    if (shipmentResult.error) setError(readableError(shipmentResult.error));
    else setShipments(shipmentResult.data ?? []);

    if (profile.role === "admin") {
      const { data, error: profileError } = await supabase
        .from("profile_access")
        .select("*")
        .order("created_at", { ascending: true });
      if (profileError) setError(readableError(profileError));
      else {
        setAllProfiles(data ?? []);
        setPendingProfiles((data ?? []).filter((item) => item.approval_status === "pending"));
      }
    }

    if (profile.role === "consumer" || profile.role === "admin") {
      const { data, error: reviewError } = await supabase
        .from("reviews")
        .select("*")
        .order("created_at", { ascending: false });
      if (reviewError) setError(readableError(reviewError));
      else setReviews(data ?? []);
    }
    if (profile.role === "consumer") {
      const [savedResult, scansResult] = await Promise.all([
        supabase.from("saved_batches").select("batch_id").eq("user_id", userId),
        supabase.from("scan_logs").select("batch_id,scanned_at").eq("user_id", userId).order("scanned_at", { ascending: false }).limit(10),
      ]);
      if (savedResult.error) setError(readableError(savedResult.error));
      else setSavedBatchIds((savedResult.data ?? []).map((item) => item.batch_id));
      if (scansResult.error) setError(readableError(scansResult.error));
      else setScanHistory(scansResult.data ?? []);
    }
  }, [profile, supabase, userId]);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let alive = true;

    async function loadSession() {
      const { data: { session }, error: sessionError } = await client.auth.getSession();
      if (!alive) return;
      if (sessionError) setError(readableError(sessionError));
      if (!session) return;
      setUserId(session.user.id);
      const { data, error: profileError } = await client
        .from("profile_access")
        .select("*")
        .eq("id", session.user.id)
        .maybeSingle();
      if (!alive) return;
      if (profileError) setError(readableError(profileError));
      else setProfile(data);
    }

    void loadSession();
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (!alive) return;
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
      if (!session) {
        setProfile(null);
        setUserId("");
        return;
      }
      setUserId(session.user.id);
      window.setTimeout(() => {
        void client.from("profile_access").select("*").eq("id", session.user.id).maybeSingle()
          .then(({ data, error: profileError }) => {
            if (!alive) return;
            if (profileError) setError(readableError(profileError));
            else setProfile(data);
          });
      }, 0);
    });

    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timeout);
  }, [refresh]);

  useEffect(() => {
    if (!traceBatch || !supabase) return;
    let active = true;
    void supabase.from("trace_events")
      .select("*")
      .eq("batch_id", traceBatch.id)
      .order("occurred_at", { ascending: true })
      .then(({ data, error: eventError }) => {
        if (!active) return;
        if (eventError) setError(readableError(eventError));
        else setTraceEvents(data ?? []);
      });
    void QRCode.toDataURL(`${window.location.origin}/trace/${encodeURIComponent(traceBatch.id)}`, {
      width: 180,
      margin: 1,
      color: { dark: "#164d36", light: "#ffffff" },
    }).then((dataUrl) => { if (active) setQrDataUrl(dataUrl); })
      .catch(() => { if (active) setQrDataUrl(""); });
    return () => { active = false; };
  }, [supabase, traceBatch]);

  const filteredBatches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("id");
    if (!query) return batches;
    return batches.filter((batch) =>
      [batch.id, batch.product_name, batch.commodity, batch.farmer_name, batch.origin]
        .some((value) => value.toLocaleLowerCase("id").includes(query)),
    );
  }, [batches, search]);

  const isConfigured = Boolean(supabase);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setMessage("");
    const result = authMode === "signup"
      ? await supabase.auth.signUp({
          email: authEmail,
          password: authPassword,
          options: {
            data: { full_name: authName, role: authRole },
            emailRedirectTo: window.location.origin,
          },
        })
      : await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword });
    setBusy(false);
    if (result.error) {
      setError(readableError(result.error));
      return;
    }
    if (authMode === "signup" && !result.data.session) {
      setMessage("Pendaftaran berhasil. Buka tautan verifikasi yang dikirim ke email Anda untuk melanjutkan.");
    }
  }

  async function signInWithGoogle() {
    if (!supabase) return;
    setBusy(true);
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    setBusy(false);
    if (authError) setError(readableError(authError));
  }

  async function sendPasswordReset() {
    if (!supabase || !authEmail) {
      setError("Isi alamat email terlebih dahulu untuk reset password.");
      return;
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(authEmail, {
      redirectTo: window.location.origin,
    });
    if (resetError) setError(readableError(resetError));
    else setMessage("Tautan reset password telah dikirim ke email Anda.");
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    if (password !== String(form.get("confirm_password"))) {
      setError("Konfirmasi password tidak sama.");
      return;
    }
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) setError(readableError(updateError));
    else {
      setPasswordRecovery(false);
      setMessage("Password berhasil diperbarui.");
    }
  }

  async function signOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(readableError(signOutError));
    else {
      setProfile(null);
      setUserId("");
      setView("overview");
    }
  }

  async function createBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !profile || !canManageSupplyChain(profile.role, profile.approval_status)) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const batchId = `AGT-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    setBusy(true);
    setError("");
    const { error: insertError } = await supabase.from("batches").insert({
      id: batchId,
      created_by: userId,
      product_name: String(form.get("product_name")),
      commodity: String(form.get("commodity")),
      variety: String(form.get("variety") || ""),
      category: String(form.get("category")),
      volume: Number(form.get("volume")),
      volume_unit: String(form.get("volume_unit")),
      farmer_name: profile.full_name,
      farmer_group: String(form.get("farmer_group") || ""),
      origin: String(form.get("origin")),
      planted_at: String(form.get("planted_at") || "") || null,
      harvested_at: String(form.get("harvested_at") || "") || null,
      expires_at: String(form.get("expires_at") || "") || null,
      cultivation: String(form.get("cultivation") || ""),
      processing: String(form.get("processing") || ""),
      packaging: String(form.get("packaging") || ""),
      distribution: String(form.get("distribution") || ""),
      status: "Menunggu verifikasi",
      is_public: false,
    });
    setBusy(false);
    if (insertError) {
      setError(readableError(insertError));
      return;
    }
    setMessage(`Batch ${batchId} berhasil dikirim dan menunggu verifikasi admin.`);
    formElement.reset();
    setView("batches");
    await refresh();
  }

  async function lookUpBatch(value = traceQuery) {
    if (!supabase) return;
    const code = value.trim().split("/").filter(Boolean).pop() ?? "";
    if (!code) {
      setError("Masukkan kode batch atau pindai QR produk.");
      return;
    }
    setBusy(true);
    setError("");
    const { data, error: batchError } = await supabase
      .from("batches")
      .select("*")
      .eq("id", code)
      .maybeSingle();
    setBusy(false);
    if (batchError) setError(readableError(batchError));
    else if (!data) {
      setTraceBatch(null);
      setError("Kode tidak ditemukan, belum diverifikasi, kedaluwarsa, atau QR telah dicabut.");
    } else {
      setTraceBatch(data);
      setTraceQuery(data.id);
      setError("");
      const { error: logError } = await supabase.from("scan_logs").insert({
        batch_id: data.id,
        user_id: userId || null,
      });
      if (logError) setError(readableError(logError));
      else if (profile?.role === "consumer") await refresh();
    }
  }

  async function toggleSavedBatch(batchId: string) {
    if (!supabase || profile?.role !== "consumer") return;
    const saved = savedBatchIds.includes(batchId);
    const result = saved
      ? await supabase.from("saved_batches").delete().eq("user_id", userId).eq("batch_id", batchId)
      : await supabase.from("saved_batches").insert({ user_id: userId, batch_id: batchId });
    if (result.error) setError(readableError(result.error));
    else {
      setSavedBatchIds((current) => saved ? current.filter((id) => id !== batchId) : [...current, batchId]);
      setMessage(saved ? "Produk dihapus dari daftar tersimpan." : "Produk disimpan ke akun Anda.");
    }
  }

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !traceBatch) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    const { error: reviewError } = await supabase.from("reviews").insert({
      batch_id: traceBatch.id,
      author_id: userId || null,
      author_name: String(form.get("author_name")),
      rating: Number(form.get("rating")),
      comment: String(form.get("comment")),
    });
    setBusy(false);
    if (reviewError) setError(readableError(reviewError));
    else {
      setMessage("Terima kasih, ulasan Anda berhasil dikirim.");
      formElement.reset();
      await refresh();
    }
  }

  async function verifyBatch(batch: Batch) {
    if (!supabase) return;
    const { error: updateError } = await supabase.from("batches").update({
      status: "Terverifikasi",
      is_public: true,
      locked_at: new Date().toISOString(),
    }).eq("id", batch.id);
    if (updateError) setError(readableError(updateError));
    else {
      const { error: eventError } = await supabase.from("trace_events").insert({
        batch_id: batch.id,
        actor_id: userId,
        event_type: "verification",
        title: "Batch diverifikasi",
        description: "Data batch disetujui oleh admin AGROTRACE.",
      });
      if (eventError) setError(readableError(eventError));
      setMessage(`Batch ${batch.id} telah diverifikasi.`);
      await refresh();
    }
  }

  async function freezeBatch(batch: Batch) {
    if (!supabase) return;
    const { error: updateError } = await supabase.from("batches").update({
      status: "Dibekukan",
      is_public: false,
      locked_at: new Date().toISOString(),
    }).eq("id", batch.id);
    if (updateError) setError(readableError(updateError));
    else {
      setMessage(`Batch ${batch.id} dibekukan dan tidak lagi ditampilkan ke publik.`);
      await refresh();
    }
  }

  async function updateProfileApproval(id: string, approvalStatus: ApprovalStatus) {
    const target = allProfiles.find((item) => item.id === id);
    if (!target) return;
    await updateUserAccess(id, target.role, approvalStatus);
  }

  async function updateUserAccess(id: string, role: Role, approvalStatus: ApprovalStatus) {
    if (!supabase || !profile || !canManageUsers(profile.role)) return;
    const { error: updateError } = await supabase.rpc("set_user_access", {
      target_user_id: id,
      new_role: role,
      new_approval_status: approvalStatus,
    });
    if (updateError) setError(readableError(updateError));
    else {
      setMessage(`Akses pengguna diperbarui: ${roleLabels[role]} · ${approvalStatus}.`);
      await refresh();
      if (id === userId) {
        const { data, error: profileError } = await supabase.from("profile_access").select("*").eq("id", id).single();
        if (profileError) setError(readableError(profileError));
        else {
          setProfile(data);
          setView("overview");
        }
      }
    }
  }

  async function createShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !profile || !canManageSupplyChain(profile.role, profile.approval_status)) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const { error: createError } = await supabase.from("shipments").insert({
      batch_id: String(form.get("batch_id")),
      farmer_id: userId,
      pickup_location: String(form.get("pickup_location")),
      destination: String(form.get("destination")),
      status: "Menunggu penawaran",
    });
    if (createError) setError(readableError(createError));
    else {
      formElement.reset();
      setMessage("Permintaan pengiriman berhasil dibuat.");
      await refresh();
    }
  }

  async function acceptShipment(shipment: Shipment) {
    if (!supabase || !profile || !canManageDistribution(profile.role, profile.approval_status)) return;
    const { error: updateError } = await supabase.from("shipments").update({
      distributor_id: userId,
      status: "Dalam perjalanan",
    }).eq("id", shipment.id);
    if (updateError) setError(readableError(updateError));
    else {
      const { error: checkpointError } = await supabase.from("shipment_checkpoints").insert({
        shipment_id: shipment.id,
        actor_id: userId,
        status: "Dijemput",
        location: shipment.pickup_location,
      });
      if (checkpointError) setError(readableError(checkpointError));
      if (checkpointError) return;
      setMessage("Permintaan diterima; checkpoint penjemputan tercatat.");
      await refresh();
    }
  }

  async function addCheckpoint(shipment: Shipment, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !profile || !canManageDistribution(profile.role, profile.approval_status)) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const status = String(form.get("status"));
    const { error: checkpointError } = await supabase.from("shipment_checkpoints").insert({
      shipment_id: shipment.id,
      actor_id: userId,
      status,
      location: String(form.get("location") || ""),
      temperature_c: String(form.get("temperature_c") || "") ? Number(form.get("temperature_c")) : null,
      notes: String(form.get("notes") || ""),
    });
    if (checkpointError) setError(readableError(checkpointError));
    else {
      const batchId = shipment.batch_id;
      const { error: shipmentError } = await supabase.from("shipments").update({
        status,
        completed_at: status === "Tiba" ? new Date().toISOString() : null,
      }).eq("id", shipment.id);
      if (shipmentError) setError(readableError(shipmentError));
      else {
        const { error: eventError } = await supabase.from("trace_events").insert({
          batch_id: batchId,
          actor_id: userId,
          event_type: "shipment_checkpoint",
          title: status,
          description: String(form.get("notes") || ""),
          location: String(form.get("location") || ""),
          temperature_c: String(form.get("temperature_c") || "") ? Number(form.get("temperature_c")) : null,
        });
        if (eventError) setError(readableError(eventError));
        formElement.reset();
        setMessage("Checkpoint pengiriman berhasil dicatat.");
        await refresh();
      }
    }
  }

  async function createService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !profile || !canManageDistribution(profile.role, profile.approval_status)) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const { error: insertError } = await supabase.from("distributor_services").insert({
      owner_id: userId,
      name: String(form.get("name")),
      vehicle_type: String(form.get("vehicle_type")),
      capacity_kg: Number(form.get("capacity_kg")),
      service_area: String(form.get("service_area")),
      price: Number(form.get("price")),
      price_unit: String(form.get("price_unit")),
      sla_hours: Number(form.get("sla_hours")) || null,
      special_handling: String(form.get("special_handling") || ""),
    });
    if (insertError) setError(readableError(insertError));
    else {
      formElement.reset();
      setMessage("Paket layanan berhasil diterbitkan.");
    }
  }

  async function saveFarm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const { error: insertError } = await supabase.from("farms").insert({
      owner_id: userId,
      name: String(form.get("name")),
      group_name: String(form.get("group_name") || ""),
      location: String(form.get("location")),
      area_hectares: Number(form.get("area_hectares")) || null,
      certifications: String(form.get("certifications") || "")
        .split(",").map((item) => item.trim()).filter(Boolean),
    });
    if (insertError) setError(readableError(insertError));
    else {
      formElement.reset();
      setMessage("Data lahan berhasil disimpan.");
    }
  }

  async function updateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !profile) return;
    const form = new FormData(event.currentTarget);
    const { error: updateError } = await supabase.from("profiles")
      .update({ full_name: String(form.get("full_name")) })
      .eq("id", userId);
    if (updateError) setError(readableError(updateError));
    else {
      const { data: accessData, error: accessError } = await supabase
        .from("profile_access")
        .select("*")
        .eq("id", userId)
        .single();
      if (accessError) setError(readableError(accessError));
      else setProfile(accessData);
      setMessage("Profil berhasil diperbarui.");
    }
  }

  async function moderateReview(review: Review) {
    if (!supabase) return;
    const { error: updateError } = await supabase.from("reviews")
      .update({ status: "hidden" }).eq("id", review.id);
    if (updateError) setError(readableError(updateError));
    else {
      setMessage("Ulasan disembunyikan dari halaman publik.");
      await refresh();
    }
  }

  async function copyTraceLink(batch: Batch) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/trace/${encodeURIComponent(batch.id)}`);
      setMessage("Tautan QR berhasil disalin.");
    } catch {
      setError("Tautan tidak dapat disalin. Periksa izin clipboard browser.");
    }
  }

  async function exportCsv() {
    const rows = batches.map((batch) => [
      batch.id,
      batch.product_name,
      batch.commodity,
      batch.farmer_name,
      batch.origin,
      batch.volume,
      batch.volume_unit,
      batch.status,
      batch.created_at,
    ]);
    const csv = [
      ["ID batch", "Produk", "Komoditas", "Petani", "Asal", "Volume", "Satuan", "Status", "Dibuat"],
      ...rows,
    ].map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `agrotrace-batch-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const nav = profile ? roleNavigation[profile.role] : [];
  const name = profile?.full_name || profile?.email || "Pengguna";

  if (!isConfigured) {
    return <SetupScreen />;
  }

  if (passwordRecovery) {
    return (
      <main className="approval-page">
        <form className="auth-card recovery-card" onSubmit={updatePassword}>
          <div className="auth-card-heading"><span className="eyebrow">KEAMANAN AKUN</span><h2>Buat password baru</h2><p>Gunakan password minimal 8 karakter.</p></div>
          <div className="form-stack">
            <Field label="Password baru"><input required minLength={8} type="password" name="password" autoComplete="new-password" /></Field>
            <Field label="Konfirmasi password"><input required minLength={8} type="password" name="confirm_password" autoComplete="new-password" /></Field>
            <Feedback error={error} message={message} />
            <button className="button primary full" disabled={busy}>{busy ? "Menyimpan..." : "Simpan password baru"}</button>
          </div>
        </form>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="auth-page">
        <div className="auth-brand"><BrandMark /><span>AGROTRACE</span></div>
        <div className="auth-layout">
          <section className="auth-story">
            <div className="eyebrow light"><span className="live-dot" /> SISTEM KETERTELUSURAN AGRIBISNIS</div>
            <h1>Dari lahan hingga ke meja Anda. <em>Semua terlacak.</em></h1>
            <p>Bangun kepercayaan lewat cerita asal-usul produk, proses yang transparan, dan data rantai pasok yang terverifikasi.</p>
            <div className="auth-story-stats">
              <span><strong>01</strong> Asal terverifikasi</span>
              <span><strong>02</strong> Rantai pasok transparan</span>
              <span><strong>03</strong> QR unik per batch</span>
            </div>
            <div className="auth-story-decoration"><QrCode size={236} strokeWidth={0.65} /></div>
          </section>
          <section className="auth-card">
            <div className="auth-card-heading">
              <span className="eyebrow">PORTAL AGROTRACE</span>
              <h2>{authMode === "login" ? "Selamat datang kembali" : "Buat akun baru"}</h2>
              <p>{authMode === "login" ? "Masuk untuk mengelola atau menelusuri produk." : "Pilih peran yang sesuai dengan aktivitas Anda."}</p>
            </div>
            <div className="auth-tabs">
              <button className={authMode === "login" ? "active" : ""} onClick={() => setAuthMode("login")}>Masuk</button>
              <button className={authMode === "signup" ? "active" : ""} onClick={() => setAuthMode("signup")}>Daftar</button>
            </div>
            <form className="form-stack" onSubmit={submitAuth}>
              {authMode === "signup" && <>
                <Field label="Nama lengkap"><input required value={authName} onChange={(event) => setAuthName(event.target.value)} placeholder="Nama Anda" autoComplete="name" /></Field>
                <Field label="Daftar sebagai">
                  <select value={authRole} onChange={(event) => setAuthRole(event.target.value as Exclude<Role, "admin">)}>
                    <option value="consumer">Konsumen</option>
                    <option value="farmer">Petani — perlu verifikasi admin</option>
                    <option value="distributor">Distributor — perlu verifikasi admin</option>
                  </select>
                </Field>
              </>}
              <Field label="Alamat email"><input required type="email" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} placeholder="nama@email.com" autoComplete="email" /></Field>
              <Field label="Password"><input required minLength={8} type="password" value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} placeholder="Minimal 8 karakter" autoComplete={authMode === "login" ? "current-password" : "new-password"} /></Field>
              {authMode === "login" && <button className="text-link reset-link" type="button" onClick={sendPasswordReset}>Lupa password?</button>}
              <Feedback error={error} message={message} />
              <button className="button primary full" disabled={busy}>{busy ? "Memproses..." : authMode === "login" ? "Masuk ke AGROTRACE" : "Buat akun"}<ArrowRight size={17} /></button>
            </form>
            <div className="auth-divider"><span />atau<span /></div>
            <button className="button google-button full" disabled={busy} onClick={signInWithGoogle}>
              <GoogleMark /> Lanjutkan dengan Google
            </button>
            <p className="auth-privacy"><ShieldCheck size={14} /> Data akun diamankan dengan autentikasi Supabase.</p>
          </section>
        </div>
      </main>
    );
  }

  if ((profile.role === "farmer" || profile.role === "distributor") && profile.approval_status !== "approved") {
    return (
      <main className="approval-page">
        <div className="approval-card">
          <div className="approval-icon"><Clock3 size={28} /></div>
          <BrandMark />
          <span className="eyebrow">AKUN {roleLabels[profile.role].toUpperCase()}</span>
          <h1>{profile.approval_status === "pending" ? "Sedang menunggu verifikasi" : profile.approval_status === "rejected" ? "Permohonan belum disetujui" : "Akun sedang ditangguhkan"}</h1>
          <p>Admin AGROTRACE perlu memverifikasi data usaha Anda sebelum fitur operasional dapat digunakan. Status akun: <StatusBadge status={profile.approval_status} />.</p>
          <button className="button secondary" onClick={signOut}><LogOut size={16} /> Keluar</button>
        </div>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? "open" : ""}`}>
        <div className="sidebar-brand"><BrandMark /><span>AGROTRACE<small>SUPPLY CHAIN PLATFORM</small></span><button className="icon-button sidebar-close" onClick={() => setMobileNavOpen(false)} aria-label="Tutup menu"><X size={18} /></button></div>
        <div className="workspace-switch"><span className="workspace-icon"><Sprout size={16} /></span><span><b>Agrotrace Indonesia</b><small>Workspace utama</small></span><ChevronDown size={15} /></div>
        <div className="nav-caption">MENU UTAMA</div>
        <nav className="side-nav">
          {nav.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id ? "selected" : ""}`} onClick={() => { setView(id); setMobileNavOpen(false); }}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {id === "verification" && pendingProfiles.length > 0 && <span className="nav-count">{pendingProfiles.length}</span>}
            </button>
          ))}
          {profile.role === "consumer" && <button className={`nav-item ${view === "trace" ? "selected" : ""}`} onClick={() => { setView("trace"); setMobileNavOpen(false); }}><Search size={18} /><span>Lacak kode batch</span></button>}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><span className="help-icon"><CircleHelp size={17} /></span><div><b>Butuh bantuan?</b><small>Pusat bantuan AGROTRACE</small></div><ArrowRight size={15} /></div>
          <div className="user-card"><div className="avatar">{initials(name)}</div><span className="user-label"><b>{name}</b><small>{roleLabels[profile.role]}</small></span><button className="icon-button" title="Keluar" onClick={signOut}><LogOut size={17} /></button></div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <button className="icon-button mobile-menu-button" onClick={() => setMobileNavOpen(true)} aria-label="Buka menu"><Menu size={20} /></button>
          <div className="breadcrumb"><span>AGROTRACE</span><span className="crumb-slash">/</span><b>{viewTitles[view]}</b></div>
          <div className="topbar-actions"><span className="connection-pill"><span /> Cloud tersambung</span><button className="icon-button notification-button" aria-label="Notifikasi"><Bell size={18} /><i /></button><div className="topbar-divider" /><div className="avatar small-avatar">{initials(name)}</div></div>
        </header>
        <main className="content-area">
          <div className="page-heading">
            <div><div className="eyebrow">{roleLabels[profile.role].toUpperCase()} WORKSPACE</div><h1>{viewTitles[view]}</h1><p>{roleDescriptions[profile.role]}</p></div>
            {profile.role === "admin" && <button className="button secondary" onClick={exportCsv}><ArrowDownToLine size={16} /> Ekspor CSV</button>}
            {profile.role === "farmer" && view !== "new-batch" && <button className="button primary" onClick={() => setView("new-batch")}><Plus size={17} /> Batch baru</button>}
          </div>

          <Feedback error={error} message={message} onDismiss={() => { setError(""); setMessage(""); }} />

          {busy && <div className="loading-bar"><span /></div>}
          {view === "overview" && <Overview
            batches={batches}
            shipments={shipments}
            reviews={reviews}
            pendingCount={pendingProfiles.length}
            role={profile.role}
            onNavigate={setView}
            onTrace={(batch) => { setTraceBatch(batch); setView("trace"); }}
          />}
          {view === "batches" && <BatchList
            batches={filteredBatches}
            role={profile.role}
            savedBatchIds={savedBatchIds}
            query={search}
            setQuery={setSearch}
            onTrace={(batch) => { setTraceBatch(batch); setTraceQuery(batch.id); setView("trace"); }}
            onToggleSaved={toggleSavedBatch}
            onVerify={verifyBatch}
            onFreeze={freezeBatch}
            onNavigate={setView}
          />}
          {view === "saved" && <SavedPanel
            batches={batches.filter((batch) => savedBatchIds.includes(batch.id))}
            allBatches={batches}
            scans={scanHistory}
            onTrace={(batch) => { setTraceBatch(batch); setTraceQuery(batch.id); setView("trace"); }}
            onToggleSaved={toggleSavedBatch}
          />}
          {view === "new-batch" && <NewBatchForm onSubmit={createBatch} onCancel={() => setView("batches")} busy={busy} />}
          {view === "trace" && <TracePanel
            traceBatch={traceBatch}
              traceEvents={traceEvents}
            query={traceQuery}
            setQuery={setTraceQuery}
            reviews={reviews.filter((review) => review.batch_id === traceBatch?.id && review.status === "published")}
            onLookup={lookUpBatch}
            onReview={submitReview}
            onOpenScanner={() => setScannerOpen(true)}
            qrDataUrl={qrDataUrl}
            role={profile.role}
            onNavigate={setView}
            onCopyLink={copyTraceLink}
          />}
          {view === "shipments" && <ShipmentPanel
            shipments={shipments}
            batches={batches}
            role={profile.role}
            onCreate={createShipment}
            onAccept={acceptShipment}
            onCheckpoint={addCheckpoint}
          />}
          {view === "services" && <ServicePanel onSubmit={createService} />}
          {view === "verification" && <VerificationPanel profiles={pendingProfiles} onUpdate={updateProfileApproval} />}
          {view === "user-management" && <UserManagementPanel profiles={allProfiles} currentUserId={userId} onUpdate={updateUserAccess} />}
          {view === "reviews" && <ReviewPanel
            reviews={profile.role === "consumer" ? reviews.filter((review) => review.author_id === userId) : reviews}
            onModerate={profile.role === "admin" ? moderateReview : undefined}
          />}
          {view === "profile" && <ProfilePanel profile={profile} onUpdate={updateProfile} onSaveFarm={saveFarm} />}
        </main>
        <footer className="app-footer"><span>© {new Date().getFullYear()} AGROTRACE</span><span><ShieldCheck size={13} /> Data rantai pasok tersimpan aman di Supabase</span><button onClick={exportCsv}>Unduh rekap <ArrowDownToLine size={13} /></button></footer>
      </div>
      {scannerOpen && <QrScanner onClose={() => setScannerOpen(false)} onScan={(value) => { setScannerOpen(false); setTraceQuery(value); void lookUpBatch(value); }} />}
    </div>
  );
}

function SetupScreen() {
  return (
    <main className="setup-page">
      <div className="setup-card">
        <div className="auth-brand"><BrandMark /><span>AGROTRACE</span></div>
        <div className="setup-symbol"><Cloud size={26} /></div>
        <span className="eyebrow">PENYIMPANAN CLOUD</span>
        <h1>Sambungkan workspace Supabase</h1>
        <p>AGROTRACE menggunakan Supabase untuk autentikasi dan penyimpanan cloud. Tambahkan URL proyek dan public key untuk memulai.</p>
        <ol className="setup-steps">
          <li><span>1</span> Salin <code>.env.example</code> menjadi <code>.env.local</code>.</li>
          <li><span>2</span> Isi URL proyek dan publishable/anon key Supabase.</li>
          <li><span>3</span> Jalankan ulang server Next.js.</li>
        </ol>
        <div className="setup-note"><ShieldCheck size={17} /><span>Jangan pernah menaruh <code>service_role</code> key di variabel <code>NEXT_PUBLIC_*</code> atau di browser.</span></div>
      </div>
    </main>
  );
}

function Overview({
  batches,
  shipments,
  reviews,
  pendingCount,
  role,
  onNavigate,
  onTrace,
}: {
  batches: Batch[];
  shipments: Shipment[];
  reviews: Review[];
  pendingCount: number;
  role: Role;
  onNavigate: (view: View) => void;
  onTrace: (batch: Batch) => void;
}) {
  const activeShipments = shipments.filter((shipment) => shipment.status !== "Tiba").length;
  const verified = batches.filter((batch) => batch.status === "Terverifikasi").length;
  const cards = role === "admin"
    ? [
        { label: "Petani & distributor", value: pendingCount, hint: "Menunggu verifikasi", icon: Users, tone: "amber" },
        { label: "Batch terdaftar", value: batches.length, hint: "Total batch dalam sistem", icon: Package, tone: "green" },
        { label: "Pengiriman aktif", value: activeShipments, hint: "Sedang diproses", icon: Truck, tone: "blue" },
        { label: "Batch terverifikasi", value: verified, hint: "Siap dilacak konsumen", icon: BadgeCheck, tone: "violet" },
      ]
    : role === "consumer"
      ? [
          { label: "Produk terlacak", value: batches.length, hint: "Batch publik tersedia", icon: QrCode, tone: "green" },
          { label: "Ulasan komunitas", value: reviews.length, hint: "Dari konsumen AGROTRACE", icon: Star, tone: "amber" },
          { label: "Asal terverifikasi", value: verified, hint: "Rantai pasok tervalidasi", icon: ShieldCheck, tone: "blue" },
          { label: "Akses transparansi", value: "24/7", hint: "Lacak produk kapan saja", icon: Leaf, tone: "violet" },
        ]
      : role === "distributor"
        ? [
            { label: "Permintaan masuk", value: shipments.filter((item) => item.status === "Menunggu penawaran").length, hint: "Menunggu respons Anda", icon: Bell, tone: "amber" },
            { label: "Sedang dikirim", value: activeShipments, hint: "Pengiriman dalam proses", icon: Truck, tone: "blue" },
            { label: "Selesai", value: shipments.filter((item) => item.status === "Tiba").length, hint: "Pengiriman tiba", icon: CheckCheck, tone: "green" },
            { label: "Batch terhubung", value: batches.length, hint: "Di dalam rantai pasok", icon: Package, tone: "violet" },
          ]
        : [
            { label: "Batch saya", value: batches.length, hint: "Tercatat di sistem", icon: Package, tone: "green" },
            { label: "Menunggu verifikasi", value: batches.filter((item) => item.status === "Menunggu verifikasi").length, hint: "Sedang ditinjau admin", icon: Clock3, tone: "amber" },
            { label: "Pengiriman aktif", value: activeShipments, hint: "Permintaan berjalan", icon: Truck, tone: "blue" },
            { label: "Terverifikasi", value: verified, hint: "Terbuka untuk konsumen", icon: BadgeCheck, tone: "violet" },
          ];

  return (
    <div className="dashboard-stack">
      <section className="welcome-banner">
        <div className="welcome-content"><span className="eyebrow light"><span className="live-dot" /> RANTAI PASOK TERHUBUNG</span><h2>Selamat datang di perjalanan produk yang lebih transparan.</h2><p>Setiap batch menyimpan cerita—dari lahan, proses panen, hingga tiba di tangan konsumen.</p><button className="button banner-button" onClick={() => onNavigate(role === "consumer" ? "trace" : role === "distributor" ? "shipments" : role === "admin" ? "verification" : "new-batch")}>{role === "consumer" ? "Lacak produk" : role === "distributor" ? "Lihat pengiriman" : role === "admin" ? "Tinjau verifikasi" : "Catat panen"}<ArrowRight size={16} /></button></div>
        <div className="banner-art"><div className="art-ring ring-one" /><div className="art-ring ring-two" /><div className="art-leaf leaf-one"><Leaf size={52} /></div><div className="art-leaf leaf-two"><Sprout size={82} /></div><div className="art-badge"><QrCode size={20} /><span>TRACEABLE<br /><b>BY DESIGN</b></span></div></div>
      </section>
      <section className="stat-grid">
        {cards.map(({ label, value, hint, icon: Icon, tone }) => <article className="stat-card" key={label}><div className="stat-top"><span>{label}</span><div className={`stat-icon ${tone}`}><Icon size={18} /></div></div><strong>{value}</strong><small>{hint}</small></article>)}
      </section>
      <div className="dashboard-columns">
        <section className="panel recent-panel">
          <PanelHeading title={role === "consumer" ? "Produk yang bisa dilacak" : "Aktivitas batch terbaru"} description="Data ketertelusuran yang tersedia di workspace" action={<button className="text-button" onClick={() => onNavigate(role === "consumer" ? "batches" : "batches")}>Lihat semua <ArrowRight size={14} /></button>} />
          {batches.length === 0 ? <EmptyState icon={<Package size={23} />} title="Belum ada batch" text={role === "consumer" ? "Belum ada produk terverifikasi untuk dilacak." : "Batch yang tercatat akan muncul di sini."} /> : <div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUK / ID BATCH</th><th>ASAL</th><th>STATUS</th><th /></tr></thead><tbody>{batches.slice(0, 5).map((batch) => <tr key={batch.id}><td><b>{batch.product_name}</b><small className="mono">{batch.id}</small></td><td><span className="table-location"><MapPin size={13} />{batch.origin}</span></td><td><StatusBadge status={batch.status} /></td><td><button className="row-action" onClick={() => onTrace(batch)} aria-label={`Lacak ${batch.product_name}`}><ArrowRight size={16} /></button></td></tr>)}</tbody></table></div>}
        </section>
        <section className="panel journey-panel">
          <PanelHeading title="Perjalanan ketertelusuran" description="4 tahap yang membangun kepercayaan" />
          <div className="journey-list">
            <JourneyStep number="01" title="Asal & lahan" text="Identitas petani, kelompok, dan lokasi budidaya." color="green" />
            <JourneyStep number="02" title="Panen & produksi" text="Komoditas, varietas, tanggal tanam, dan hasil panen." color="lime" />
            <JourneyStep number="03" title="Pengolahan & QC" text="Sortasi, grading, proses pascapanen, dan kemasan." color="teal" />
            <JourneyStep number="04" title="Distribusi" text="Checkpoint pengiriman hingga produk tiba." color="blue" />
          </div>
        </section>
      </div>
    </div>
  );
}

function SavedPanel({
  batches,
  allBatches,
  scans,
  onTrace,
  onToggleSaved,
}: {
  batches: Batch[];
  allBatches: Batch[];
  scans: { batch_id: string | null; scanned_at: string }[];
  onTrace: (batch: Batch) => void;
  onToggleSaved: (batchId: string) => void;
}) {
  return (
    <div className="saved-layout">
      <section className="panel"><PanelHeading title="Produk tersimpan" description="Daftar produk yang Anda simpan di akun AGROTRACE." />{batches.length === 0 ? <EmptyState icon={<Bookmark size={23} />} title="Belum ada produk tersimpan" text="Simpan batch dari halaman jelajahi produk untuk menemukannya kembali di sini." /> : <div className="saved-product-list">{batches.map((batch) => <article className="saved-product" key={batch.id}><div className="icon-tile green"><Leaf size={18} /></div><div className="saved-product-info"><b>{batch.product_name}</b><small className="mono">{batch.id}</small><small>{batch.origin}</small></div><StatusBadge status={batch.status} /><button className="mini-action" onClick={() => onTrace(batch)} aria-label={`Lacak ${batch.product_name}`}><ArrowRight size={15} /></button><button className="mini-action" onClick={() => onToggleSaved(batch.id)} aria-label={`Hapus ${batch.product_name} dari tersimpan`}><BookmarkCheck size={15} /></button></article>)}</div>}</section>
      <section className="panel"><PanelHeading title="Riwayat scan" description="10 pemindaian terakhir dari akun Anda." />{scans.length === 0 ? <EmptyState icon={<QrCode size={23} />} title="Belum ada riwayat scan" text="Batch yang Anda lacak akan tercatat di sini." /> : <div className="scan-history-list">{scans.map((scan, index) => <div className="scan-history-item" key={`${scan.batch_id}-${scan.scanned_at}-${index}`}><span className="history-qr"><QrCode size={15} /></span><span className="scan-history-code"><b>{scan.batch_id ?? "Batch tidak tersedia"}</b><small>{new Date(scan.scanned_at).toLocaleString("id-ID")}</small></span><button className="row-action" disabled={!allBatches.some((batch) => batch.id === scan.batch_id)} onClick={() => { const batch = allBatches.find((item) => item.id === scan.batch_id); if (batch) onTrace(batch); }} aria-label="Lacak batch"><ArrowRight size={15} /></button></div>)}</div>}</section>
    </div>
  );
}

function BatchList({
  batches,
  role,
  savedBatchIds,
  query,
  setQuery,
  onTrace,
  onToggleSaved,
  onVerify,
  onFreeze,
  onNavigate,
}: {
  batches: Batch[];
  role: Role;
  savedBatchIds: string[];
  query: string;
  setQuery: (value: string) => void;
  onTrace: (batch: Batch) => void;
  onToggleSaved: (batchId: string) => void;
  onVerify: (batch: Batch) => void;
  onFreeze: (batch: Batch) => void;
  onNavigate: (view: View) => void;
}) {
  return (
    <section className="panel">
      <div className="list-toolbar"><div className="search-field"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari produk, ID batch, petani, atau asal..." /><button className="icon-button" title="Filter"><Filter size={16} /></button></div>{role === "farmer" && <button className="button primary" onClick={() => onNavigate("new-batch")}><Plus size={16} /> Input batch</button>}</div>
      {batches.length === 0 ? <EmptyState icon={<Package size={23} />} title="Batch belum ditemukan" text={query ? "Coba kata kunci yang berbeda." : "Belum ada data batch yang tersedia."} /> : <div className="table-scroll"><table className="data-table batch-table"><thead><tr><th>PRODUK / BATCH</th><th>PETANI / ASAL</th><th>PANEN</th><th>VOLUME</th><th>STATUS</th><th>AKSI</th></tr></thead><tbody>{batches.map((batch) => <tr key={batch.id}><td><b>{batch.product_name}</b><small className="mono">{batch.id} · {batch.commodity}</small></td><td><b>{batch.farmer_name}</b><small>{batch.origin}</small></td><td>{formatDate(batch.harvested_at)}</td><td>{batch.volume} {batch.volume_unit}</td><td><StatusBadge status={batch.status} /></td><td><div className="table-actions">{role === "consumer" && <button className="mini-action" onClick={() => onToggleSaved(batch.id)} title={savedBatchIds.includes(batch.id) ? "Hapus dari tersimpan" : "Simpan produk"}>{savedBatchIds.includes(batch.id) ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}</button>}{role === "admin" && batch.status !== "Terverifikasi" && batch.status !== "Dibekukan" && <button className="mini-action approve" onClick={() => onVerify(batch)} title="Verifikasi"><Check size={15} /></button>}{role === "admin" && batch.status !== "Dibekukan" && <button className="mini-action reject" onClick={() => onFreeze(batch)} title="Bekukan batch"><ShieldCheck size={15} /></button>}<button className="mini-action" onClick={() => onTrace(batch)} title="Lihat ketertelusuran"><ArrowRight size={15} /></button></div></td></tr>)}</tbody></table></div>}
      <div className="table-footer"><span>Menampilkan {batches.length} batch</span><span><ShieldCheck size={14} /> Data yang terlihat mengikuti hak akses Anda</span></div>
    </section>
  );
}

function NewBatchForm({ onSubmit, onCancel, busy }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void; busy: boolean }) {
  return (
    <form className="panel form-panel" onSubmit={onSubmit}>
      <PanelHeading title="Informasi batch panen" description="Batch baru menunggu pemeriksaan admin sebelum dapat ditampilkan ke publik." />
      <div className="form-section-title"><span>01</span> Identitas produk</div>
      <div className="form-grid">
        <Field label="Nama produk"><input required name="product_name" placeholder="Contoh: Kopi Arabika Ijen" /></Field>
        <Field label="Komoditas"><input required name="commodity" placeholder="Contoh: Kopi" /></Field>
        <Field label="Varietas"><input name="variety" placeholder="Contoh: Arabika" /></Field>
        <Field label="Kategori"><select name="category" required defaultValue=""><option value="" disabled>Pilih kategori</option><option>Tanaman pangan</option><option>Hortikultura</option><option>Perkebunan</option><option>Peternakan</option><option>Perikanan</option><option>Lainnya</option></select></Field>
        <Field label="Volume panen"><input required type="number" min="0.01" step="0.01" name="volume" placeholder="120" /></Field>
        <Field label="Satuan"><select name="volume_unit"><option>kg</option><option>ton</option><option>ikat</option><option>peti</option><option>liter</option></select></Field>
        <Field label="Kelompok tani"><input name="farmer_group" placeholder="Nama kelompok (opsional)" /></Field>
        <Field label="Lokasi asal"><input required name="origin" placeholder="Desa, kabupaten, provinsi" /></Field>
        <Field label="Tanggal tanam"><input type="date" name="planted_at" /></Field>
        <Field label="Tanggal panen"><input type="date" name="harvested_at" /></Field>
        <Field label="Tanggal kedaluwarsa"><input type="date" name="expires_at" /></Field>
      </div>
      <div className="form-section-title"><span>02</span> Budidaya & pascapanen</div>
      <div className="form-grid">
        <Field label="Pupuk, pestisida, metode budidaya" wide><textarea name="cultivation" rows={3} placeholder="Catat input pertanian, metode budidaya, atau sertifikasi..." /></Field>
        <Field label="Sortasi, grading & pengolahan" wide><textarea name="processing" rows={3} placeholder="Catat proses pascapanen, yield, dan pemeriksaan mutu..." /></Field>
        <Field label="Kemasan"><input name="packaging" placeholder="Kemasan food-grade, berat bersih..." /></Field>
        <Field label="Rencana distribusi"><input name="distribution" placeholder="Tujuan atau mitra distribusi" /></Field>
      </div>
      <div className="form-note"><ShieldCheck size={17} /><span>Data pribadi seperti NIK tidak ditampilkan di halaman publik. Batch akan berstatus <b>Menunggu verifikasi</b> sampai disetujui admin.</span></div>
      <div className="form-actions"><button type="button" className="button secondary" onClick={onCancel}>Batal</button><button className="button primary" disabled={busy}><FileCheck2 size={16} />{busy ? "Menyimpan..." : "Simpan batch"}</button></div>
    </form>
  );
}

function TracePanel({
  traceBatch,
  traceEvents,
  query,
  setQuery,
  reviews,
  onLookup,
  onReview,
  onOpenScanner,
  qrDataUrl,
  role,
  onNavigate,
  onCopyLink,
}: {
  traceBatch: Batch | null;
  traceEvents: import("@/lib/database.types").TraceEvent[];
  query: string;
  setQuery: (value: string) => void;
  reviews: Review[];
  onLookup: (value?: string) => void;
  onReview: (event: FormEvent<HTMLFormElement>) => void;
  onOpenScanner: () => void;
  qrDataUrl: string;
  role: Role;
  onNavigate: (view: View) => void;
  onCopyLink: (batch: Batch) => void;
}) {
  return (
    <div className="trace-layout">
      <div className="trace-main">
        <section className="trace-search panel">
          <div className="trace-search-copy"><div className="icon-tile green"><QrCode size={19} /></div><div><h2>Telusuri asal produk</h2><p>Masukkan kode dari kemasan atau pindai QR untuk melihat perjalanan batch.</p></div></div>
          <form className="trace-search-form" onSubmit={(event) => { event.preventDefault(); onLookup(); }}><div className="search-field trace-input"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Contoh: AGT-2026-AB12CD" /><button type="button" className="scan-button" onClick={onOpenScanner}><QrCode size={17} /><span>Scan</span></button></div><button className="button primary">Lacak <ArrowRight size={16} /></button></form>
        </section>
        {traceBatch ? <>
          <section className="trace-hero"><div className="trace-hero-top"><StatusBadge status={traceBatch.status} />{traceBatch.status === "Terverifikasi" && <span className="verified-label"><ShieldCheck size={14} /> RANTAI PASOK TERVERIFIKASI</span>}</div><span className="mono trace-code">{traceBatch.id}</span><h2>{traceBatch.product_name}</h2><p className="trace-origin"><MapPin size={15} />{traceBatch.origin}</p><div className="trace-facts"><span><small>KOMODITAS</small><b>{traceBatch.commodity}{traceBatch.variety ? ` · ${traceBatch.variety}` : ""}</b></span><span><small>VOLUME PANEN</small><b>{traceBatch.volume} {traceBatch.volume_unit}</b></span><span><small>KELOMPOK TANI</small><b>{traceBatch.farmer_group || "—"}</b></span></div></section>
          {traceBatch.status !== "Terverifikasi" && <div className="warning-banner"><Clock3 size={17} /><span>Batch ini belum diverifikasi admin. Informasi yang tampil belum menjadi klaim rantai pasok terverifikasi.</span></div>}
          {new Date(`${traceBatch.expires_at ?? "2999-12-31"}T00:00:00`) < new Date() && <div className="warning-banner danger-banner"><CircleHelp size={17} /><span>Batch ini telah melewati tanggal kedaluwarsa yang dicatat.</span></div>}
          <section className="panel timeline-panel"><PanelHeading title="Perjalanan produk" description="Riwayat asal, proses, dan perpindahan batch" /><div className="timeline">
            <TimelineItem icon={<MapPin size={17} />} title="Asal & identitas petani" date={formatDate(traceBatch.created_at)} description={`Dikelola oleh ${traceBatch.farmer_name}${traceBatch.farmer_group ? ` · ${traceBatch.farmer_group}` : ""}. Lokasi budidaya: ${traceBatch.origin}.`} color="green" />
            <TimelineItem icon={<Sprout size={17} />} title="Produksi hulu & panen" date={formatDate(traceBatch.harvested_at)} description={`Tanggal tanam: ${formatDate(traceBatch.planted_at)}. ${traceBatch.cultivation || "Informasi metode budidaya belum dicatat."}`} color="lime" />
            <TimelineItem icon={<Warehouse size={17} />} title="Sortasi, pengolahan & kemasan" date="Data batch" description={`${traceBatch.processing || "Informasi proses belum dicatat."}${traceBatch.packaging ? ` Kemasan: ${traceBatch.packaging}.` : ""}`} color="teal" />
            <TimelineItem icon={<Truck size={17} />} title="Distribusi" date="Pelacakan berlanjut" description={traceBatch.distribution || "Checkpoint distribusi akan tampil saat dicatat oleh distributor."} color="blue" last />
            {traceEvents.map((item) => <TimelineItem key={item.id} icon={<BadgeCheck size={17} />} title={item.title} date={formatDate(item.occurred_at)} description={[item.description, item.location && `Lokasi: ${item.location}`, item.temperature_c !== null && `Suhu: ${item.temperature_c} °C`].filter(Boolean).join(" · ") || "Peristiwa tercatat di rantai pasok."} color="green" />)}
          </div></section>
          <section className="panel review-section"><PanelHeading title="Ulasan produk" description={`${reviews.length} ulasan terverifikasi publik`} />{role === "consumer" ? <form className="review-form" onSubmit={onReview}><Field label="Nama"><input required name="author_name" placeholder="Nama Anda" /></Field><Field label="Rating"><select name="rating" defaultValue="5"><option value="5">★★★★★ · Sangat baik</option><option value="4">★★★★ · Baik</option><option value="3">★★★ · Cukup</option><option value="2">★★ · Kurang</option><option value="1">★ · Perlu perbaikan</option></select></Field><Field label="Komentar" wide><textarea required name="comment" rows={2} placeholder="Ceritakan pengalaman Anda dengan produk ini..." /></Field><button className="button primary compact">Kirim ulasan <ArrowRight size={15} /></button></form> : <p className="empty-reviews">Ulasan publik hanya dapat dikirim oleh akun konsumen.</p>}{reviews.length === 0 ? <p className="empty-reviews">Belum ada ulasan untuk batch ini.</p> : <div className="review-list">{reviews.map((review) => <ReviewCard key={review.id} review={review} />)}</div>}</section>
        </> : <section className="panel trace-empty"><div className="empty-qr"><QrCode size={32} /></div><h2>Perjalanan produk, dengan bukti.</h2><p>Scan QR di kemasan atau masukkan kode batch untuk melihat asal bahan baku, catatan proses, dan jalur distribusi.</p><button className="text-button" onClick={() => onNavigate("batches")}>Jelajahi produk publik <ArrowRight size={15} /></button></section>}
      </div>
      <aside className="trace-aside">
        <section className="panel trust-card"><div className="trust-icon"><ShieldCheck size={22} /></div><h3>Transparansi yang bisa ditelusuri</h3><p>Setiap checkpoint dicatat sebagai bagian dari riwayat batch.</p><div className="trust-row"><CheckCircle /> Data asal tercatat</div><div className="trust-row"><CheckCircle /> Status verifikasi jelas</div><div className="trust-row"><CheckCircle /> QR terhubung ke batch</div></section>
        {traceBatch && <section className="panel qr-card"><div className="qr-card-heading"><div><h3>QR batch</h3><p>Bagikan tautan pelacakan publik</p></div><QrCode size={18} /></div>{qrDataUrl ? <Image src={qrDataUrl} width={140} height={140} unoptimized alt={`QR untuk batch ${traceBatch.id}`} /> : <div className="qr-placeholder"><QrCode size={32} /></div>}<p className="mono qr-id">{traceBatch.id}</p><a className="button secondary full" href={qrDataUrl} download={`AGROTRACE-QR-${traceBatch.id}.png`}><ArrowDownToLine size={15} /> Unduh QR PNG</a><button className="button secondary full" onClick={() => onCopyLink(traceBatch)}><ArrowRight size={15} /> Salin tautan</button></section>}
        <section className="privacy-note"><ShieldCheck size={17} /><p><b>Privasi petani dijaga.</b><br />NIK, kontak, dan koordinat detail lahan tidak ditampilkan di halaman publik.</p></section>
      </aside>
    </div>
  );
}

function ShipmentPanel({
  shipments,
  batches,
  role,
  onCreate,
  onAccept,
  onCheckpoint,
}: {
  shipments: Shipment[];
  batches: Batch[];
  role: Role;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onAccept: (shipment: Shipment) => void;
  onCheckpoint: (shipment: Shipment, event: FormEvent<HTMLFormElement>) => void;
}) {
  const isFarmer = role === "farmer";
  const isDistributor = role === "distributor";
  return (
    <div className="two-panel-layout">
      {isFarmer && <form className="panel form-panel compact-panel" onSubmit={onCreate}><PanelHeading title="Ajukan pengiriman" description="Hubungkan batch panen dengan layanan distribusi." /><div className="form-stack"><Field label="Batch"><select required name="batch_id" defaultValue=""><option value="" disabled>Pilih batch terverifikasi</option>{batches.filter((batch) => batch.status === "Terverifikasi").map((batch) => <option key={batch.id} value={batch.id}>{batch.id} · {batch.product_name}</option>)}</select></Field><Field label="Lokasi penjemputan"><input required name="pickup_location" placeholder="Lokasi kebun / gudang" /></Field><Field label="Tujuan"><input required name="destination" placeholder="Alamat tujuan pengiriman" /></Field><button className="button primary full"><Plus size={16} /> Ajukan pengiriman</button></div></form>}
      <section className="panel shipment-list-panel"><PanelHeading title={isDistributor ? "Permintaan & perjalanan" : "Riwayat pengiriman"} description="Checkpoint custody tercatat untuk transparansi rantai pasok." />{shipments.length === 0 ? <EmptyState icon={<Truck size={23} />} title="Belum ada pengiriman" text="Permintaan pengiriman yang masuk akan muncul di sini." /> : <div className="shipment-list">{shipments.map((shipment) => <article className="shipment-card" key={shipment.id}><div className="shipment-card-top"><span className="mono">{shipment.id.slice(0, 8).toUpperCase()}</span><StatusBadge status={shipment.status} /></div><b>{batches.find((batch) => batch.id === shipment.batch_id)?.product_name ?? shipment.batch_id}</b><div className="route-line"><span><MapPin size={14} />{shipment.pickup_location}</span><ArrowRight size={15} /><span><MapPin size={14} />{shipment.destination}</span></div><small>Diajukan {formatDate(shipment.requested_at)}</small>{isDistributor && !shipment.distributor_id && <button className="button primary compact" onClick={() => onAccept(shipment)}><Check size={15} /> Terima permintaan</button>}{isDistributor && shipment.distributor_id && shipment.status !== "Tiba" && <form className="checkpoint-form" onSubmit={(event) => onCheckpoint(shipment, event)}><select name="status" defaultValue=""><option value="" disabled>Checkpoint</option><option value="Transit">Transit</option><option value="Tiba">Tiba</option></select><input name="location" placeholder="Lokasi sekarang" /><input name="temperature_c" type="number" step="0.1" placeholder="°C" /><button className="button secondary compact">Catat</button></form>}</article>)}</div>}</section>
    </div>
  );
}

function ServicePanel({ onSubmit }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <section className="panel form-panel"><PanelHeading title="Katalog penawaran jasa angkut" description="Publikasikan kapasitas armada dan wilayah operasional." /><form onSubmit={onSubmit}><div className="form-grid"><Field label="Nama paket layanan"><input required name="name" placeholder="Angkut hasil panen reguler" /></Field><Field label="Jenis kendaraan"><select name="vehicle_type"><option>Bak terbuka</option><option>Box</option><option>Chiller / cold chain</option></select></Field><Field label="Kapasitas (kg)"><input required min="1" type="number" name="capacity_kg" /></Field><Field label="Wilayah layanan"><input required name="service_area" placeholder="Kabupaten / rute" /></Field><Field label="Tarif"><input required min="0" type="number" name="price" /></Field><Field label="Satuan tarif"><select name="price_unit"><option>per rit</option><option>per kg</option><option>per km</option></select></Field><Field label="SLA (jam)"><input type="number" min="1" name="sla_hours" /></Field><Field label="Penanganan khusus"><input name="special_handling" placeholder="Mis. suhu 4–8°C" /></Field></div><div className="form-actions"><button className="button primary"><Plus size={16} /> Terbitkan layanan</button></div></form></section>;
}

function VerificationPanel({ profiles, onUpdate }: { profiles: Profile[]; onUpdate: (id: string, status: ApprovalStatus) => void }) {
  return <section className="panel"><PanelHeading title="Antrean verifikasi akun" description="Periksa identitas usaha sebelum akun operasional diaktifkan." />{profiles.length === 0 ? <EmptyState icon={<CheckCheck size={23} />} title="Semua beres" text="Tidak ada akun yang menunggu verifikasi." /> : <div className="verification-list">{profiles.map((item) => <article className="verification-card" key={item.id}><div className="avatar">{initials(item.full_name)}</div><div className="verification-detail"><b>{item.full_name || "Nama belum diisi"}</b><span>{item.email}</span><small>Terdaftar {formatDate(item.created_at)}</small></div><span className="role-chip">{roleLabels[item.role]}</span><div className="verification-actions"><button className="button primary compact" onClick={() => onUpdate(item.id, "approved")}><Check size={15} /> Setujui</button><button className="button danger compact" onClick={() => onUpdate(item.id, "rejected")}>Tolak</button></div></article>)}</div>}</section>;
}

function UserManagementPanel({
  profiles,
  currentUserId,
  onUpdate,
}: {
  profiles: Profile[];
  currentUserId: string;
  onUpdate: (id: string, role: Role, status: ApprovalStatus) => void;
}) {
  const [query, setQuery] = useState("");
  const filteredProfiles = profiles.filter((profile) =>
    `${profile.full_name} ${profile.email} ${roleLabels[profile.role]}`
      .toLocaleLowerCase("id")
      .includes(query.trim().toLocaleLowerCase("id")),
  );

  return (
    <section className="panel">
      <PanelHeading
        title="Manajemen pengguna"
        description="Ubah role dan status persetujuan. Admin tidak dapat diangkat saat registrasi."
        action={<span className="role-chip">{profiles.length} akun</span>}
      />
      <div className="user-management-toolbar">
        <div className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama, email, atau role..." /></div>
      </div>
      {filteredProfiles.length === 0
        ? <EmptyState icon={<Users size={23} />} title="Pengguna tidak ditemukan" text="Coba kata kunci yang berbeda." />
        : <div className="user-management-list">
          {filteredProfiles.map((item) => (
            <form
              className="user-management-row"
              key={item.id}
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const role = String(form.get("role"));
                const status = String(form.get("approval_status"));
                if (isRole(role) && isApprovalStatus(status)) onUpdate(item.id, role, status);
              }}
            >
              <div className="avatar">{initials(item.full_name)}</div>
              <div className="verification-detail"><b>{item.full_name || "Nama belum diisi"}{item.id === currentUserId && <span className="you-chip">Anda</span>}</b><span>{item.email}</span><small>Terdaftar {formatDate(item.created_at)}</small></div>
              <label className="admin-select"><span>Role</span><select name="role" defaultValue={item.role} aria-label={`Role ${item.email}`}><option value="farmer">Petani</option><option value="distributor">Distributor</option><option value="consumer">Konsumen</option><option value="admin">Admin Website</option></select></label>
              <label className="admin-select"><span>Status</span><select name="approval_status" defaultValue={item.approval_status} aria-label={`Status ${item.email}`}><option value="pending">Pending</option><option value="approved">Aktif</option><option value="rejected">Ditolak</option><option value="suspended">Ditangguhkan</option></select></label>
              <button className="button secondary compact"><Check size={14} /> Simpan</button>
            </form>
          ))}
        </div>}
      <div className="table-footer"><span>Hanya admin yang dapat mengubah role dan status.</span><span><ShieldCheck size={14} /> Perubahan dicatat di audit log</span></div>
    </section>
  );
}

function ReviewPanel({ reviews, onModerate }: { reviews: Review[]; onModerate?: (review: Review) => void }) {
  return <section className="panel"><PanelHeading title={onModerate ? "Moderasi ulasan" : "Ulasan saya"} description="Ulasan publik membantu konsumen mengambil keputusan." />{reviews.length === 0 ? <EmptyState icon={<Star size={23} />} title="Belum ada ulasan" text="Ulasan produk yang diterbitkan akan tampil di sini." /> : <div className="review-list standalone">{reviews.map((review) => <div key={review.id} className="review-row"><ReviewCard review={review} /><div className="review-batch">Batch <b>{review.batch_id}</b></div>{onModerate && review.status === "published" && <button className="button danger compact" onClick={() => onModerate(review)}>Sembunyikan</button>}</div>)}</div>}</section>;
}

function ProfilePanel({ profile, onUpdate, onSaveFarm }: { profile: Profile; onUpdate: (event: FormEvent<HTMLFormElement>) => void; onSaveFarm: (event: FormEvent<HTMLFormElement>) => void }) {
  return <div className="profile-layout"><form className="panel form-panel" onSubmit={onUpdate}><PanelHeading title="Informasi akun" description="Perbarui nama profil yang ditampilkan pada aktivitas Anda." /><div className="form-stack"><Field label="Nama lengkap"><input name="full_name" required defaultValue={profile.full_name} /></Field><Field label="Email"><input value={profile.email} disabled /></Field><Field label="Peran"><input value={roleLabels[profile.role]} disabled /></Field><Field label="Status akun"><div className="profile-status"><StatusBadge status={profile.approval_status} /></div></Field><button className="button primary">Simpan profil</button></div></form>{profile.role === "farmer" && <form className="panel form-panel" onSubmit={onSaveFarm}><PanelHeading title="Profil lahan" description="Informasi kontak pribadi tidak ditampilkan di QR publik." /><div className="form-stack"><Field label="Nama lahan"><input required name="name" placeholder="Nama lahan / kebun" /></Field><Field label="Kelompok tani"><input name="group_name" /></Field><Field label="Lokasi umum"><input required name="location" placeholder="Desa, kabupaten, provinsi" /></Field><Field label="Luas lahan (hektare)"><input type="number" min="0" step="0.01" name="area_hectares" /></Field><Field label="Sertifikasi (pisahkan koma)"><input name="certifications" placeholder="Organik, GAP" /></Field><button className="button primary"><Plus size={16} /> Simpan lahan</button></div></form>}</div>;
}

function PanelHeading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>;
}

function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`field ${wide ? "wide" : ""}`}><span>{label}</span>{children}</label>;
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`status-badge ${statusClass[status] ?? "neutral"}`}><i />{status}</span>;
}

function Feedback({ error, message, onDismiss }: { error: string; message: string; onDismiss?: () => void }) {
  if (!error && !message) return null;
  return <div className={`feedback ${error ? "error" : "success"}`} role={error ? "alert" : "status"}><span>{error || message}</span>{onDismiss && <button onClick={onDismiss} aria-label="Tutup pemberitahuan"><X size={15} /></button>}</div>;
}

function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <div className="empty-state"><div>{icon}</div><b>{title}</b><p>{text}</p></div>;
}

function JourneyStep({ number, title, text, color }: { number: string; title: string; text: string; color: string }) {
  return <div className="journey-step"><span className={`journey-number ${color}`}>{number}</span><div><b>{title}</b><p>{text}</p></div></div>;
}

function TimelineItem({ icon, title, date, description, color, last = false }: { icon: ReactNode; title: string; date: string; description: string; color: string; last?: boolean }) {
  return <div className={`timeline-item ${last ? "last" : ""}`}><div className={`timeline-icon ${color}`}>{icon}</div><div className="timeline-content"><div className="timeline-title"><b>{title}</b><small>{date}</small></div><p>{description}</p></div></div>;
}

function ReviewCard({ review }: { review: Review }) {
  return <article className="review-card"><div className="review-avatar">{initials(review.author_name)}</div><div className="review-copy"><div className="review-meta"><b>{review.author_name}</b><span className="stars">{Array.from({ length: 5 }, (_, index) => <Star key={index} size={13} fill={index < review.rating ? "currentColor" : "none"} />)}</span></div><p>{review.comment}</p><small>{formatDate(review.created_at)}</small></div></article>;
}

function CheckCircle() {
  return <span className="check-circle"><Check size={11} /></span>;
}

function BrandMark() {
  return <span className="brand-mark"><Sprout size={20} strokeWidth={2.2} /></span>;
}

function GoogleMark() {
  return <span className="google-mark">G</span>;
}
