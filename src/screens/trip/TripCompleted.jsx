import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PrimaryButton, Stars } from "../../components/ui";
import { useRide } from "../../context/RideContext";
import { formatDistance, formatEgp, formatMinutes } from "../../lib/geo";

const PAYMENT_LABELS = {
  cash: "نقدًا",
  wallet: "المحفظة",
  card: "بطاقة",
  bank: "تحويل بنكي",
};

function paymentReceivedText(method) {
  if (method === "wallet") return "تم استلام المبلغ من محفظتك";
  if (method === "card") return "تم استلام المبلغ من بطاقتك";
  if (method === "bank") return "تم استلام المبلغ بالتحويل البنكي";
  return "تم استلام المبلغ نقدًا بواسطة الكابتن";
}

function formatCompletionTime(ride) {
  const stamp = ride?.completed_at || ride?.settled_at || ride?.updated_at || ride?.created_at;
  const date = stamp ? new Date(stamp) : new Date();
  try {
    return date.toLocaleString("ar-EG", {
      hour: "numeric",
      minute: "2-digit",
      day: "numeric",
      month: "long",
    });
  } catch {
    return date.toLocaleString();
  }
}

export default function TripCompleted() {
  const navigate = useNavigate();
  const { pickup, destination, selectedRide, driver, paymentMethod, activeRide, updateRideStatus, setActiveRide, setDriver } = useRide();
  const [rating, setRating] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    setError("");
    setLoading(true);
    try {
      await updateRideStatus("completed", { rider_rating: rating });
      setActiveRide(null);
      setDriver(null);
      navigate("/home");
    } catch (err) {
      setError(err.message || "تعذر حفظ التقييم");
    } finally {
      setLoading(false);
    }
  }

  const name = driver?.full_name || "السائق";
  const carLine = [driver?.car_model, driver?.plate_number].filter(Boolean).join(" · ");
  const method = activeRide?.payment_method || paymentMethod;
  const total = activeRide?.passenger_total ?? activeRide?.fare ?? selectedRide?.price ?? 0;
  const fromLabel = activeRide?.pickup_address || pickup?.label || "—";
  const toLabel = activeRide?.dropoff_address || destination?.label || "—";

  return (
    <div className="flex-1 flex flex-col px-6 pt-8">
      <div className="flex flex-col items-center text-center">
        <span className="w-16 h-16 rounded-full bg-brand-700 text-white flex items-center justify-center text-3xl shadow-card">✓</span>
        <h1 className="text-xl font-extrabold mt-3">تم إنهاء الرحلة</h1>
        <p className="text-ink/50 text-[13px] mt-1">تم الوصول إلى وجهتك بنجاح</p>
      </div>

      <div className="mt-6 rounded-2xl bg-white shadow-card p-5">
        <div className="flex items-center justify-between">
          <p className="font-extrabold text-[14px]">تقرير استلام الفلوس</p>
          <span className="text-[11px] font-bold text-brand-700 bg-brand-100 rounded-full px-2.5 py-1">مكتمل</span>
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-brand-50 border border-brand-100 px-3 py-2.5">
          <span className="w-6 h-6 rounded-full bg-brand-700 text-white flex items-center justify-center text-[13px]">✓</span>
          <p className="text-[13px] font-bold text-brand-700">{paymentReceivedText(method)}</p>
        </div>
        <div className="mt-4 space-y-2">
          <Row label="من" value={fromLabel} />
          <Row label="إلى" value={toLabel} />
          {activeRide?.distance_km != null && <Row label="المسافة" value={formatDistance(Number(activeRide.distance_km) || 0)} />}
          {activeRide?.duration_min != null && <Row label="المدة" value={formatMinutes(activeRide.duration_min || 0)} />}
          <Row label="طريقة الدفع" value={PAYMENT_LABELS[method] || "نقدًا"} />
          <Row label="وقت الإنهاء" value={formatCompletionTime(activeRide)} />
        </div>
        <div className="border-t border-black/5 mt-3 pt-3 flex items-center justify-between">
          <span className="text-[13px] font-bold">الإجمالي المستلم</span>
          <span className="text-[18px] font-extrabold text-brand-700">{formatEgp(total)}</span>
        </div>
      </div>

      <div className="mt-5 rounded-2xl border border-black/10 p-4 flex flex-col items-center gap-2">
        <p className="font-bold text-[14px]">{name}</p>
        <p className="text-ink/45 text-[12px]">{carLine || selectedRide?.label || "—"}</p>
        <p className="text-ink/50 text-[12px]">قيّم رحلتك{driver ? ` مع ${name}` : ""}</p>
        <Stars value={rating} onChange={setRating} />
      </div>

      {error && <p className="text-red-500 text-[13px] mt-3">{error}</p>}

      <div className="flex-1" />
      <div className="pb-6 pt-6">
        <PrimaryButton onClick={handleSubmit} disabled={rating === 0 || loading}>
          {loading ? "جاري الإرسال..." : "إرسال التقييم"}
        </PrimaryButton>
      </div>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[13px]">
      <span className="text-ink/50 shrink-0">{label}</span>
      <span className="font-semibold text-left truncate">{value}</span>
    </div>
  );
}
