// كباتن قريبون على الخريطة قبل الطلب — مثل شاشة أوبر/كريم الرئيسية.
// القراءة تتم عبر دالة قاعدة البيانات nearby_captains (بدون أسماء أو تليفونات)
// لأن سياسات الأمان تمنع قراءة جدول السائقين مباشرة.
import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { isInQalyubia } from "./geo";

export async function fetchNearbyCaptains(lat, lng, radiusKm = 10) {
  if (!isInQalyubia(lat, lng)) return [];
  try {
    const { data, error } = await supabase.rpc("nearby_captains", {
      p_lat: lat,
      p_lng: lng,
      p_radius_km: radiusKm,
    });
    if (error) throw error;
    return (data || [])
      .map((row) => ({
        id: String(row.id),
        lat: Number(row.lat),
        lng: Number(row.lng),
        heading: Number.isFinite(Number(row.heading)) ? Number(row.heading) : 0,
        type: row.ride_type || row.vehicle_type || "car",
      }))
      .filter((c) => isInQalyubia(c.lat, c.lng));
  } catch (err) {
    console.error("nearby_captains:", err);
    return [];
  }
}

/**
 * Hook: يجيب الكباتن المتاحين حول نقطة ويحدّثهم كل فترة (poll خفيف).
 * enabled=false يوقف الجلب (مثلاً أثناء رحلة جارية).
 */
export function useNearbyCaptains(center, { radiusKm = 10, refreshMs = 12000, enabled = true } = {}) {
  const [captains, setCaptains] = useState([]);
  const timerRef = useRef(null);
  const lat = center?.lat;
  const lng = center?.lng;

  useEffect(() => {
    if (!enabled || lat == null || lng == null) {
      setCaptains([]);
      return undefined;
    }
    let cancelled = false;
    async function tick() {
      const rows = await fetchNearbyCaptains(lat, lng, radiusKm);
      if (!cancelled) setCaptains(rows);
    }
    tick();
    timerRef.current = setInterval(tick, refreshMs);
    return () => {
      cancelled = true;
      clearInterval(timerRef.current);
    };
  }, [lat, lng, radiusKm, refreshMs, enabled]);

  return { captains, count: captains.length };
}
