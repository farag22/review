import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import MapView from "../../components/MapView";
import RideLiveOverlay from "../../components/RideLiveOverlay";
import RideStageBar from "../../components/RideStageBar";
import { PrimaryButton } from "../../components/ui";
import { useRide } from "../../context/RideContext";
import { formatMinutes, getRoute, haversineKm, isInQalyubia, minutesOnly, formatDistance } from "../../lib/geo";
import { shareRideSummary } from "../../lib/shareRide";
import { supabase } from "../../lib/supabase";

export default function ConfirmPickup() {
  const navigate = useNavigate();
  const { pickup, destination, driver, refreshDriver, activeRide, updateRideStatus, cancelRide, route, setActiveRide } = useRide();
  const [error, setError] = useState("");
  // مسار قدوم الكابتن إلى نقطة الالتقاء (خط أخضر حي) — منفصل عن مسار الرحلة الباهت
  const [approach, setApproach] = useState(null);
  const approachRef = useRef({ at: 0, lat: null, lng: null });

  useEffect(() => {
    const driverId = activeRide?.driver_id;
    if (!driverId) return undefined;
    refreshDriver(driverId);
    const poll = setInterval(() => refreshDriver(driverId), 4000);
    const channel = supabase
      .channel(`pickup-driver-${driverId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "drivers", filter: `id=eq.${driverId}` },
        () => refreshDriver(driverId)
      )
      .subscribe();
    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [activeRide?.driver_id, refreshDriver]);

  useEffect(() => {
    const rideId = activeRide?.id;
    if (!rideId) return undefined;
    const applyRide = (ride) => {
      if (!ride) return;
      setActiveRide(ride);
      if (ride.status === "in_progress") navigate("/trip-progress");
      if (ride.status === "completed") navigate("/trip-completed");
    };
    const channel = supabase
      .channel(`pickup-ride-${rideId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "rides", filter: `id=eq.${rideId}` },
        (payload) => applyRide(payload.new)
      )
      .subscribe();
    // احتياط: استطلاع دوري لو فات حدث الوقت الحقيقي (مثلاً الكابتن بدأ الرحلة)
    const poll = setInterval(async () => {
      const { data } = await supabase.from("rides").select("*").eq("id", rideId).maybeSingle();
      if (data && data.status !== "accepted" && data.status !== "arrived") applyRide(data);
      else if (data) setActiveRide(data);
    }, 3000);
    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [activeRide?.id, navigate, setActiveRide]);

  const mapPickup = useMemo(
    () =>
      activeRide?.pickup_lat != null
        ? { lat: activeRide.pickup_lat, lng: activeRide.pickup_lng, label: activeRide.pickup_address }
        : pickup,
    [activeRide?.pickup_lat, activeRide?.pickup_lng, activeRide?.pickup_address, pickup]
  );
  const mapDestination = useMemo(
    () =>
      activeRide?.dropoff_lat != null
        ? { lat: activeRide.dropoff_lat, lng: activeRide.dropoff_lng, label: activeRide.dropoff_address }
        : destination,
    [activeRide?.dropoff_lat, activeRide?.dropoff_lng, activeRide?.dropoff_address, destination]
  );

  // إعادة حساب مسار قدوم الكابتن كلما تحرك مسافة تستحق (أو كل 25 ثانية)
  useEffect(() => {
    if (!driver?.lat || !mapPickup?.lat) return undefined;
    const last = approachRef.current;
    const movedKm = last.lat != null ? haversineKm({ lat: last.lat, lng: last.lng }, driver) : Infinity;
    const staleMs = Date.now() - last.at;
    if (movedKm < 0.04 && staleMs < 10000) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (!isInQalyubia(driver.lat, driver.lng)) return;
      const r = await getRoute({ lat: driver.lat, lng: driver.lng }, mapPickup);
      if (cancelled) return;
      approachRef.current = { at: Date.now(), lat: driver.lat, lng: driver.lng };
      if (r) setApproach(r);
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [driver?.lat, driver?.lng, mapPickup?.lat, mapPickup?.lng]);

  const status = activeRide?.status || "accepted";
  const arrived = status === "arrived";

  // ETA حقيقي على الطريق من مسار القدوم؛ بديله تقدير خط مستقيم
  const eta = approach?.durationMin
    ?? minutesOnly(
      driver?.lat && mapPickup?.lat
        ? (haversineKm(driver, mapPickup) / 28) * 60
        : activeRide?.duration_min
          ? Math.max(2, activeRide.duration_min * 0.2)
          : 5
    );
  const approachDistance = approach?.distanceKm;

  async function startTrip() {
    setError("");
    try {
      await updateRideStatus("in_progress");
      navigate("/trip-progress");
    } catch (err) {
      // الكابتن بدأ الرحلة بالفعل من جهته — نتابع للتتبع بدل إظهار خطأ
      if (/لا يمكن بدء الرحلة/.test(err?.message || "")) {
        navigate("/trip-progress");
        return;
      }
      setError(err.message || "تعذر بدء الرحلة");
    }
  }

  const [lateTick, setLateTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setLateTick(Date.now()), 20000);
    return () => clearInterval(t);
  }, []);
  const acceptedMs = activeRide?.accepted_at ? new Date(activeRide.accepted_at).getTime() : null;
  const lateByMin = !arrived && acceptedMs ? Math.floor((lateTick - acceptedMs) / 60000) - Math.max(5, Math.ceil(eta || 0) + 3) : 0;
  const isLate = lateByMin > 0;

  async function handleCancel() {
    try {
      await cancelRide();
      navigate("/home");
    } catch (err) {
      setError(err.message || "تعذر إلغاء الطلب");
    }
  }

  const name = driver?.full_name || "جاري تحديد السائق";
  const car = [driver?.car_model, driver?.plate_number].filter(Boolean).join(" · ");
  const driverType = driver?.ride_type || driver?.vehicle_type || activeRide?.ride_type;

  return (
    <div className="ride-live">
      <div className="ride-live-map">
        <MapView
          fill
          follow
          height="100%"
          pickup={mapPickup}
          destination={mapDestination}
          driver={driver}
          driverType={driverType}
          userLocation={pickup}
          path={approach?.path || route?.path}
          secondaryPath={approach?.path ? route?.path : null}
          routeInfo={approach || route}
          showRecenter
        />
      </div>

      <RideLiveOverlay
        badge={arrived ? "الكابتن وصل" : "السائق في الطريق"}
        phone={driver?.phone}
        chatTitle="مراسلة السائق"
        chatBody="التتبع يعمل على الخريطة. يمكنك التواصل أثناء انتظار الوصول."
        rideId={activeRide?.id}
        senderRole="rider"
        otherLabel="الكابتن"
      />

      {arrived ? (
        <div className="absolute top-20 left-4 right-4 z-30 rounded-2xl bg-brand-700 text-white px-4 py-3 shadow-[0_12px_30px_rgba(15,23,42,0.28)] flex items-center gap-3" role="alert">
          <span className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center text-xl">✓</span>
          <div className="flex-1 min-w-0">
            <p className="font-extrabold text-[14px]">الكابتن وصل إلى نقطة الالتقاء</p>
            <p className="text-[11px] text-white/75 mt-0.5">توجه إلى المركبة وابدأ رحلتك</p>
          </div>
        </div>
      ) : null}

      <div className="ride-live-sheet bg-white rounded-t-3xl px-5 pt-4 pb-6 shadow-[0_-8px_24px_rgba(0,0,0,0.06)] space-y-4">
        <RideStageBar status={status} />

        <div className="flex items-center justify-between">
          <div>
            <p className="font-extrabold text-[15px]">
              {arrived ? "الكابتن في انتظارك" : driver ? "السائق في الطريق إليك" : "بانتظار تعيين سائق"}
            </p>
            <p className="text-ink/50 text-[12px] mt-0.5">
              {arrived ? "عند نقطة الالتقاء الآن" : approachDistance != null
                ? `يصل خلال ${formatMinutes(eta)} · يبعد ${formatDistance(approachDistance)}`
                : `يصل خلال ${formatMinutes(eta)}`}
            </p>
          </div>
          {!arrived ? (
            <span className="text-brand-600 font-black text-[22px] tabular-nums" dir="ltr">{eta}<span className="text-[12px] font-bold"> د</span></span>
          ) : null}
        </div>

        <div className="rounded-2xl bg-sand p-3 flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-brand-100 flex items-center justify-center font-bold text-brand-700">
            {name[0]}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-[14px]">{name}</p>
            <p className="text-[12px] text-ink/50 truncate">
              {car || "سيتم عرض بيانات السيارة عند التعيين"}
              {driver?.rating ? ` · ★ ${driver.rating}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              shareRideSummary({
                driverName: driver?.full_name,
                car: driver?.car_model,
                plate: driver?.plate_number,
                pickupLabel: mapPickup?.label || pickup?.label,
                destinationLabel: mapDestination?.label || destination?.label,
                etaMin: eta,
              })
            }
            className="shrink-0 w-10 h-10 rounded-full bg-white border border-black/10 flex items-center justify-center text-brand-700"
            aria-label="مشاركة الرحلة"
            title="مشاركة الرحلة"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <circle cx="6" cy="12" r="2.5" stroke="currentColor" strokeWidth="2" />
              <circle cx="18" cy="6" r="2.5" stroke="currentColor" strokeWidth="2" />
              <circle cx="18" cy="18" r="2.5" stroke="currentColor" strokeWidth="2" />
              <path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
        </div>

        <div className="rounded-xl border border-black/10 p-3">
          <p className="text-[12px] text-ink/45">نقطة الالتقاء</p>
          <p className="text-[13px] font-semibold mt-0.5">{mapPickup?.label || pickup?.label || "الموقع الحالي"}</p>
        </div>

        {isLate && (
          <p className="text-[12px] font-bold text-amber-700 bg-amber-50 rounded-lg px-3 py-2 text-center">
            الكابتن اتأخر عن الوقت المتوقع. تقدر تلغي الطلب في أي وقت قبل بدء الرحلة.
          </p>
        )}
        {error && <p className="text-red-500 text-[13px]">{error}</p>}

        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={handleCancel}
            className="h-12 rounded-2xl border border-red-200 text-red-500 font-bold text-[13px]"
          >
            إلغاء الطلب
          </button>
          <PrimaryButton onClick={startTrip} className="h-12" disabled={!driver}>
            {arrived ? "ابدأ الرحلة الآن" : "بدء الرحلة"}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}
