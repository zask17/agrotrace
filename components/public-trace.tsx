"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, BadgeCheck, CircleHelp, MapPin, QrCode, ShieldCheck, Sprout, Star, Truck, Warehouse } from "lucide-react";
import type { Batch, Review, TraceEvent } from "@/lib/database.types";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

function formatDate(value: string | null) {
  if (!value) return "Belum dicatat";
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default function PublicTrace({ batchId }: { batchId: string }) {
  const supabase = getSupabaseBrowserClient();
  const [batch, setBatch] = useState<Batch | null>(null);
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [canReview, setCanReview] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadTrace() {
      if (!supabase) {
        setError("Ketertelusuran cloud belum dikonfigurasi.");
        setLoading(false);
        return;
      }
      const { data: batchData, error: batchError } = await supabase
        .from("batches")
        .select("*")
        .eq("id", batchId)
        .maybeSingle();
      if (!active) return;
      if (batchError) {
        setError(batchError.message);
        setLoading(false);
        return;
      }
      if (!batchData) {
        setError("Kode batch tidak ditemukan, belum diverifikasi, atau tidak lagi tersedia.");
        setLoading(false);
        return;
      }
      setBatch(batchData);
      const [eventResult, reviewResult, userResult] = await Promise.all([
        supabase.from("trace_events").select("*").eq("batch_id", batchId).order("occurred_at", { ascending: true }),
        supabase.from("reviews").select("*").eq("batch_id", batchId).eq("status", "published").order("created_at", { ascending: false }),
        supabase.auth.getUser(),
      ]);
      if (!active) return;
      if (eventResult.error) setError(eventResult.error.message);
      else setEvents(eventResult.data ?? []);
      if (reviewResult.error) setError(reviewResult.error.message);
      else setReviews(reviewResult.data ?? []);
      if (userResult.data.user) {
        const { data: profile } = await supabase.from("profile_access").select("role").eq("id", userResult.data.user.id).maybeSingle();
        if (active) setCanReview(profile?.role === "consumer");
      }
      const { error: logError } = await supabase.from("scan_logs").insert({
        batch_id: batchData.id,
        user_id: userResult.data.user?.id ?? null,
      });
      if (logError && active) setError(logError.message);
      if (active) setLoading(false);
    }
    void loadTrace();
    return () => { active = false; };
  }, [batchId, supabase]);

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !batch) return;
    const formElement = event.currentTarget;
    const formData = new FormData(formElement);
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) {
      setError("Masuk dengan akun konsumen untuk mengirim ulasan.");
      return;
    }
    const { error: insertError } = await supabase.from("reviews").insert({
      batch_id: batch.id,
      author_id: user.id,
      author_name: String(formData.get("author_name")),
      rating: Number(formData.get("rating")),
      comment: String(formData.get("comment")),
    });
    if (insertError) setError(insertError.message);
    else {
      setMessage("Ulasan Anda berhasil dikirim.");
      formElement.reset();
      const { data } = await supabase.from("reviews").select("*").eq("batch_id", batch.id).eq("status", "published").order("created_at", { ascending: false });
      if (data) setReviews(data);
    }
  }

  return (
    <main className="public-trace-page">
      <header className="public-trace-header"><Link href="/"><span className="brand-mark"><Sprout size={19} /></span>AGROTRACE</Link><span>Rantai pasok transparan · Produk agribisnis</span></header>
      <div className="public-trace-content">
        {loading ? <div className="panel empty-state"><div><QrCode size={24} /></div><b>Memuat ketertelusuran...</b><p>Mengambil catatan batch dari penyimpanan cloud.</p></div> : error && !batch ? <div className="public-trace-error"><CircleHelp size={25} /><h1>Batch tidak tersedia</h1><p>{error}</p><Link className="button secondary" href="/">Kembali ke AGROTRACE</Link></div> : batch && <>
          {error && <div className="feedback error" role="alert">{error}</div>}
          {message && <div className="feedback success" role="status">{message}</div>}
          <article className="public-trace-card">
            <section className="trace-hero">
              <div className="trace-hero-top"><span className={`status-badge ${batch.status === "Terverifikasi" ? "success" : "warning"}`}><i />{batch.status}</span>{batch.status === "Terverifikasi" && <span className="verified-label"><ShieldCheck size={14} /> RANTAI PASOK TERVERIFIKASI</span>}</div>
              <span className="mono trace-code">{batch.id}</span>
              <h2>{batch.product_name}</h2>
              <p className="trace-origin"><MapPin size={15} />{batch.origin}</p>
              <div className="trace-facts"><span><small>KOMODITAS</small><b>{batch.commodity}{batch.variety ? ` · ${batch.variety}` : ""}</b></span><span><small>VOLUME</small><b>{batch.volume} {batch.volume_unit}</b></span><span><small>KELOMPOK TANI</small><b>{batch.farmer_group || "—"}</b></span></div>
            </section>
            {batch.status !== "Terverifikasi" && <div className="warning-banner"><CircleHelp size={17} /><span>Data batch ini belum diverifikasi. Jangan menganggap informasi ini sebagai klaim rantai pasok terverifikasi.</span></div>}
            {batch.expires_at && new Date(`${batch.expires_at}T00:00:00`) < new Date() && <div className="warning-banner danger-banner"><CircleHelp size={17} /><span>Batch telah melewati tanggal kedaluwarsa yang dicatat.</span></div>}
            <section className="timeline-panel"><div className="panel-heading"><div><h2>Perjalanan produk</h2><p>Asal bahan baku, proses produksi, dan checkpoint distribusi.</p></div><BadgeCheck size={19} color="#538566" /></div>
              <div className="timeline">
                <Timeline icon={<MapPin size={16} />} title="Asal & identitas petani" date={formatDate(batch.created_at)} description={`${batch.farmer_name}${batch.farmer_group ? ` · ${batch.farmer_group}` : ""}. Lokasi budidaya: ${batch.origin}.`} color="green" />
                <Timeline icon={<Sprout size={16} />} title="Produksi hulu & panen" date={formatDate(batch.harvested_at)} description={`Tanggal tanam: ${formatDate(batch.planted_at)}. ${batch.cultivation || "Informasi metode budidaya belum dicatat."}`} color="lime" />
                <Timeline icon={<Warehouse size={16} />} title="Sortasi, pengolahan & kemasan" date="Catatan batch" description={`${batch.processing || "Informasi proses belum dicatat."}${batch.packaging ? ` Kemasan: ${batch.packaging}.` : ""}`} color="teal" />
                <Timeline icon={<Truck size={16} />} title="Distribusi" date="Checkpoint pengiriman" description={batch.distribution || "Riwayat perjalanan akan ditampilkan melalui checkpoint distributor."} color="blue" />
                {events.map((item) => <Timeline key={item.id} icon={<BadgeCheck size={16} />} title={item.title} date={formatDate(item.occurred_at)} description={[item.description, item.location && `Lokasi: ${item.location}`, item.temperature_c !== null && `Suhu: ${item.temperature_c} °C`].filter(Boolean).join(" · ") || "Pembaruan rantai pasok tercatat."} color="green" hash={item.event_hash} />)}
              </div>
            </section>
            <section className="review-section">
              <div className="panel-heading"><div><h2>Ulasan konsumen</h2><p>{reviews.length} ulasan untuk produk ini</p></div><Star size={18} color="#d5a548" /></div>
              {canReview ? <form className="review-form" onSubmit={submitReview}><label className="field"><span>Nama</span><input required name="author_name" placeholder="Nama Anda" /></label><label className="field"><span>Rating</span><select name="rating" defaultValue="5"><option value="5">★★★★★ · Sangat baik</option><option value="4">★★★★☆ · Baik</option><option value="3">★★★☆☆ · Cukup</option><option value="2">★★☆☆☆ · Kurang</option><option value="1">★☆☆☆☆ · Perlu perbaikan</option></select></label><label className="field wide"><span>Komentar</span><textarea required name="comment" rows={2} placeholder="Bagikan pengalaman produk Anda..." /></label><button className="button primary compact">Kirim ulasan <ArrowRight size={14} /></button></form> : <p className="empty-reviews">Untuk mengirim ulasan, <Link className="text-button" href="/">masuk sebagai konsumen</Link>.</p>}
              <div className="review-list">{reviews.map((review) => <article className="review-card" key={review.id}><span className="review-avatar">{review.author_name.slice(0, 1).toUpperCase()}</span><div className="review-copy"><div className="review-meta"><b>{review.author_name}</b><span className="stars">{Array.from({ length: 5 }, (_, i) => <Star key={i} size={12} fill={i < review.rating ? "currentColor" : "none"} />)}</span></div><p>{review.comment}</p><small>{formatDate(review.created_at)}</small></div></article>)}</div>
            </section>
          </article>
          <p className="public-trace-foot"><ShieldCheck size={13} /> AGROTRACE · Informasi sensitif petani disamarkan untuk menjaga privasi.</p>
        </>}
      </div>
    </main>
  );
}

function Timeline({ icon, title, date, description, color, hash }: { icon: React.ReactNode; title: string; date: string; description: string; color: string; hash?: string }) {
  return <div className="timeline-item"><div className={`timeline-icon ${color}`}>{icon}</div><div className="timeline-content"><div className="timeline-title"><b>{title}</b><small>{date}</small></div><p>{description}</p>{hash && <small className="event-hash">Integritas event · {hash.slice(0, 16)}…</small>}</div></div>;
}
