import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import { formatEgp } from "../../lib/geo";
import { isAdminUser } from "../../lib/admin";

const TYPE_LABELS = {
  economy: "عربية عادية",
  comfort: "عربية فاخرة",
  masseya: "عربية مميزة",
  tuktuk: "توكتوك",
  motorcycle: "موتوسيكل",
  scooter: "سكوتر",
};

const STATUS_LABELS = {
  requested: "معلق",
  scheduled: "مجدول",
  accepted: "مقبول",
  arrived: "وصل",
  in_progress: "جارية",
  completed: "مكتملة",
  cancelled: "ملغاة",
};

const TABS = [
  { id: "overview", label: "نظرة عامة" },
  { id: "topups", label: "طلبات الشحن" },
  { id: "drivers", label: "السائقون" },
  { id: "rides", label: "الرحلات" },
  { id: "riders", label: "الركاب" },
];

const TOPUP_STATUS = {
  pending: "معلق",
  approved: "موافق",
  rejected: "مرفوض",
};

export default function AdminDashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [drivers, setDrivers] = useState([]);
  const [rides, setRides] = useState([]);
  const [riders, setRiders] = useState([]);
  const [topups, setTopups] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [assignments, setAssignments] = useState({});

  async function load() {
    setError("");
    setLoading(true);
    const [
      { data: driverRows, error: dErr },
      { data: rideRows, error: rErr },
      { data: riderRows, error: pErr },
      { data: topupRows, error: tErr },
    ] = await Promise.all([
      supabase.from("drivers").select("*").order("created_at", { ascending: false }),
      supabase.from("rides").select("*").order("requested_at", { ascending: false }).limit(80),
      supabase.from("profiles").select("id, full_name, phone, role, created_at").order("created_at", { ascending: false }).limit(80),
      supabase.from("wallet_requests").select("*").order("created_at", { ascending: false }).limit(80),
    ]);
    if (dErr || rErr || pErr || tErr) {
      setError(
        dErr?.message ||
          rErr?.message ||
          pErr?.message ||
          tErr?.message ||
          "تعذر تحميل بيانات الإدارة. شغّل supabase/admin.sql ثم supabase/wallet-requests.sql"
      );
    }
    setDrivers(driverRows || []);
    setRides(rideRows || []);
    setRiders(riderRows || []);
    setTopups(topupRows || []);
    setLoading(false);
  }

  useEffect(() => {
    let cancelled = false;
    async function guard() {
      if (!user?.id) return;
      const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
      if (cancelled) return;
      if (!isAdminUser(user, data?.role)) {
        navigate("/admin", { replace: true });
        return;
      }
      await load();
    }
    guard();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const stats = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayIso = today.toISOString();
    const todayRides = rides.filter((r) => (r.requested_at || "") >= todayIso);
    const completed = rides.filter((r) => r.status === "completed");
    const revenue = completed.reduce((sum, r) => sum + (Number(r.fare) || 0), 0);
    return {
      drivers: drivers.length,
      online: drivers.filter((d) => d.is_online).length,
      riders: riders.filter((p) => p.role !== "admin").length,
      rides: rides.length,
      today: todayRides.length,
      active: rides.filter((r) => ["accepted", "arrived", "in_progress"].includes(r.status)).length,
      pending: rides.filter((r) => r.status === "requested").length,
      topups: topups.filter((t) => t.status === "pending").length,
      revenue,
    };
  }, [drivers, rides, riders, topups]);

  function riderName(userId) {
    const row = riders.find((p) => p.id === userId);
    return row?.full_name || row?.phone || "راكب";
  }

  async function reviewTopup(request, approve) {
    setBusyId(request.id);
    const isDebt = request.kind === "debt_pay";
    const { data, error: err } = await supabase.rpc("review_wallet_request", {
      p_request_id: request.id,
      p_approve: approve,
      p_note: approve
        ? isDebt
          ? "تمت الموافقة وخصم المبلغ من المديونية"
          : "تمت الموافقة وإضافة الرصيد"
        : isDebt
          ? "رفض طلب السداد"
          : "رفض طلب الشحن",
    });
    setBusyId(null);
    if (err) {
      setError(err.message || "تعذر مراجعة الطلب. شغّل supabase/fix-settlement.sql");
      return;
    }
    const updated = Array.isArray(data) ? data[0] : data;
    setTopups((list) => list.map((row) => (row.id === request.id ? { ...row, ...updated } : row)));
    if (isDebt) {
      const { data: driverRows } = await supabase
        .from("drivers")
        .select("*")
        .order("created_at", { ascending: false });
      if (driverRows) setDrivers(driverRows);
    }
  }

  async function setDriverStatus(driver, status) {
    setBusyId(driver.id);
    const fields = { status };
    if (status !== "approved") fields.is_online = false;
    const { error: err } = await supabase
      .from("drivers")
      .update(fields)
      .eq("id", driver.id);
    setBusyId(null);
    if (err) {
      setError(err.message);
      return;
    }
    setDrivers((list) => list.map((d) => (d.id === driver.id ? { ...d, ...fields } : d)));
  }

  async function cancelRide(ride) {
    setBusyId(ride.id);
    const { error: err } = await supabase.from("rides").update({ status: "cancelled" }).eq("id", ride.id);
    setBusyId(null);
    if (err) {
      setError(err.message);
      return;
    }
    setRides((list) => list.map((r) => (r.id === ride.id ? { ...r, status: "cancelled" } : r)));
  }

  async function assignRide(ride) {
    const driverId = assignments[ride.id];
    if (!driverId) {
      setError("اختر كابتنًا أولاً لإسناد الرحلة");
      return;
    }
    setBusyId(ride.id);
    const { data, error: err } = await supabase
      .from("rides")
      .update({
        driver_id: driverId,
        status: "accepted",
        accepted_at: new Date().toISOString(),
      })
      .eq("id", ride.id)
      .eq("status", "requested")
      .is("driver_id", null)
      .select()
      .maybeSingle();
    setBusyId(null);
    if (err) {
      setError(err.message || "تعذر إسناد الرحلة للكابتن");
      return;
    }
    if (!data) {
      setError("تم التعامل مع الرحلة من مستخدم آخر، حدّث الصفحة وحاول مجددًا");
      return;
    }
    setRides((list) => list.map((r) => (r.id === ride.id ? { ...r, ...data } : r)));
    setAssignments((current) => {
      const next = { ...current };
      delete next[ride.id];
      return next;
    });
  }

  const name = user?.user_metadata?.full_name || "المدير";

  return (
    <div className="flex-1 flex flex-col">
      <div className="px-5 pt-5 flex items-center justify-between">
        <div>
          <p className="text-[12px] text-ink/50">إدارة Sahil Drive</p>
          <p className="font-extrabold text-[18px]">{name}</p>
        </div>
        <button
          onClick={() => navigate("/admin/profile")}
          className="w-11 h-11 rounded-full bg-brand-600 text-white font-bold flex items-center justify-center"
        >
          {name ? name[0] : "م"}
        </button>
        <button
          onClick={() => navigate("/admin/pricing")}
          className="h-10 px-3 rounded-xl bg-amber-50 text-amber-700 text-[12px] font-bold"
        >
          التسعير
        </button>
      </div>

      <div className="px-5 mt-4 flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`h-10 px-4 rounded-full text-[13px] font-bold whitespace-nowrap ${
              tab === t.id ? "bg-brand-600 text-white" : "bg-white border border-black/10 text-ink/70"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="px-5 mt-3 text-red-500 text-[13px]">{error}</p>}
      {loading && <p className="px-5 mt-6 text-ink/45 text-[13px]">جاري التحميل...</p>}

      {!loading && tab === "overview" && (
        <div className="px-5 mt-5 grid grid-cols-2 gap-3 pb-6">
          <Stat label="سائقون" value={stats.drivers} />
          <Stat label="متصل الآن" value={stats.online} />
          <Stat label="ركاب" value={stats.riders} />
          <Stat label="رحلات اليوم" value={stats.today} />
          <Stat label="رحلات نشطة" value={stats.active} />
          <Stat label="طلبات معلّقة" value={stats.pending} />
          <Stat label="شحن معلّق" value={stats.topups} />
          <div className="col-span-2 rounded-2xl bg-brand-600 text-white p-4">
            <p className="text-[12px] text-white/80">إيراد الرحلات المكتملة</p>
            <p className="text-[22px] font-extrabold mt-1">{formatEgp(stats.revenue)}</p>
          </div>
        </div>
      )}

      {!loading && tab === "topups" && (
        <div className="px-5 mt-4 space-y-3 pb-6">
          {topups.length === 0 && <Empty text="لا توجد طلبات شحن بعد" />}
          {topups.map((req) => (
            <div key={req.id} className="rounded-2xl bg-white shadow-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-[14px]">{riderName(req.user_id)}</p>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      req.kind === "debt_pay"
                        ? "bg-red-50 text-red-600"
                        : "bg-brand-50 text-brand-700"
                    }`}>
                      {req.kind === "debt_pay" ? "سداد مديونية" : "شحن رصيد"}
                    </span>
                  </div>
                  <p className="text-[12px] text-ink/50 mt-0.5" dir="ltr">{req.phone_number || "بدون رقم تحويل"}</p>
                </div>
                <span className={`text-[11px] font-bold px-2 py-1 rounded-lg ${
                  req.status === "pending"
                    ? "bg-amber-50 text-amber-700"
                    : req.status === "approved"
                      ? "bg-brand-50 text-brand-700"
                      : "bg-red-50 text-red-600"
                }`}>
                  {TOPUP_STATUS[req.status] || req.status}
                </span>
              </div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-ink/50">المبلغ</span>
                <span className="font-extrabold">{formatEgp(req.amount)}</span>
              </div>
              {req.receipt_image_url && (
                <a
                  href={req.receipt_image_url}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-xl overflow-hidden border border-black/5"
                >
                  <img src={req.receipt_image_url} alt="إيصال التحويل" className="w-full h-36 object-cover" />
                </a>
              )}
              {req.status === "pending" && (
                <div className="flex gap-2">
                  <button
                    disabled={busyId === req.id}
                    onClick={() => reviewTopup(req, true)}
                    className="flex-1 h-11 rounded-xl bg-emerald-600 text-white text-[13px] font-bold disabled:opacity-40"
                  >
                    {busyId === req.id ? "..." : "موافق"}
                  </button>
                  <button
                    disabled={busyId === req.id}
                    onClick={() => reviewTopup(req, false)}
                    className="flex-1 h-11 rounded-xl border border-red-200 text-red-500 text-[13px] font-bold disabled:opacity-40"
                  >
                    رفض
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && tab === "drivers" && (
        <div className="px-5 mt-4 space-y-3 pb-6">
          {drivers.length === 0 && <Empty text="لا يوجد سائقون بعد" />}
          {drivers.map((d) => (
            <div key={d.id} className="rounded-2xl bg-white shadow-card p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-[14px]">{d.full_name || "سائق"}</p>
                  <p className="text-[12px] text-ink/50 mt-0.5">
                    {d.phone || "بدون هاتف"} · {d.car_model || "مركبة"} {d.plate_number ? `· ${d.plate_number}` : ""}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span
                    className={`text-[11px] font-bold px-2 py-1 rounded-lg ${
                      d.is_online ? "bg-brand-50 text-brand-700" : "bg-sand text-ink/50"
                    }`}
                  >
                    {d.is_online ? "متصل" : "غير متصل"}
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2 py-1 rounded-lg ${
                      d.status === "approved"
                        ? "bg-brand-50 text-brand-700"
                        : d.status === "suspended"
                          ? "bg-red-50 text-red-600"
                          : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {d.status === "approved" ? "معتمد" : d.status === "suspended" ? "موقوف" : "معلق"}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between text-[12px] text-ink/50">
                <span>{TYPE_LABELS[d.ride_type] || d.ride_type || "بدون نوع"}</span>
                <span>{d.rating ? `★ ${d.rating}` : ""}</span>
              </div>
              {d.status === "approved" ? (
                <button
                  disabled={busyId === d.id}
                  onClick={() => setDriverStatus(d, "suspended")}
                  className="w-full h-10 rounded-xl border border-red-200 text-red-600 text-[13px] font-bold"
                >
                  إيقاف الكابتن
                </button>
              ) : (
                <button
                  disabled={busyId === d.id}
                  onClick={() => setDriverStatus(d, "approved")}
                  className="w-full h-10 rounded-xl bg-brand-600 text-white text-[13px] font-bold"
                >
                  {d.status === "suspended" ? "إعادة تفعيل الكابتن" : "اعتماد الكابتن"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && tab === "rides" && (
        <div className="px-5 mt-4 space-y-3 pb-6">
          {rides.length === 0 && <Empty text="لا توجد رحلات بعد" />}
          {rides.map((r) => (
            <div key={r.id} className="rounded-2xl bg-white shadow-card p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-[13px] truncate">{r.pickup_address || "نقطة الانطلاق"}</p>
                  <p className="text-[12px] text-ink/50 truncate">إلى {r.dropoff_address || "الوجهة"}</p>
                </div>
                <span className="text-[11px] font-bold bg-sand px-2 py-1 rounded-lg shrink-0">
                  {STATUS_LABELS[r.status] || r.status}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px] text-ink/50">
                <span>{TYPE_LABELS[r.ride_type] || r.ride_type || "—"}</span>
                <span>{formatEgp(r.fare)}</span>
              </div>
              {r.status === "requested" && (
                <div className="space-y-2 pt-1">
                  <div className="flex gap-2">
                    <select
                      value={assignments[r.id] || ""}
                      onChange={(event) =>
                        setAssignments((current) => ({ ...current, [r.id]: event.target.value }))
                      }
                      className="min-w-0 flex-1 h-10 rounded-xl border border-black/10 bg-white px-3 text-[12px] font-bold text-ink"
                    >
                      <option value="">اختر كابتنًا للإسناد</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name || "كابتن"}{d.is_online ? " · متصل" : " · غير متصل"}
                        </option>
                      ))}
                    </select>
                    <button
                      disabled={busyId === r.id || !assignments[r.id]}
                      onClick={() => assignRide(r)}
                      className="h-10 px-3 rounded-xl bg-brand-600 text-white text-[12px] font-bold disabled:opacity-40"
                    >
                      {busyId === r.id ? "..." : "إسناد"}
                    </button>
                  </div>
                  <button
                    disabled={busyId === r.id}
                    onClick={() => cancelRide(r)}
                    className="w-full h-10 rounded-xl border border-red-200 text-red-500 text-[13px] font-bold disabled:opacity-40"
                  >
                    إلغاء الرحلة
                  </button>
                </div>
              )}
              {["accepted", "arrived", "in_progress"].includes(r.status) && (
                <button
                  disabled={busyId === r.id}
                  onClick={() => cancelRide(r)}
                  className="w-full h-10 rounded-xl border border-red-200 text-red-500 text-[13px] font-bold disabled:opacity-40"
                >
                  إلغاء الرحلة
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && tab === "riders" && (
        <div className="px-5 mt-4 space-y-3 pb-6">
          {riders.length === 0 && <Empty text="لا يوجد ركاب بعد" />}
          {riders.map((p) => (
            <div key={p.id} className="rounded-2xl bg-white shadow-card p-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-bold text-[14px]">{p.full_name || "راكب"}</p>
                <p className="text-[12px] text-ink/50 mt-0.5">{p.phone || "بدون هاتف"}</p>
              </div>
              <span className="text-[11px] font-bold bg-sand px-2 py-1 rounded-lg">
                {p.role === "admin" ? "إدارة" : p.role === "captain" ? "كابتن" : "راكب"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-2xl bg-white shadow-card p-4">
      <p className="text-[12px] text-ink/50">{label}</p>
      <p className="text-[22px] font-extrabold mt-1">{value}</p>
    </div>
  );
}

function Empty({ text }) {
  return <p className="text-[13px] text-ink/50 bg-white rounded-2xl p-4">{text}</p>;
}
