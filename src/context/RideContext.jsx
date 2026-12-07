import { useNavigate, useLocation } from "react-router-dom";
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "./AuthContext";
import {
  calcFare,
  DEFAULT_LOCATION,
  geoErrorMessage,
  getCurrentCoords,
  getFareProfile,
  getRoute,
  haversineKm,
  isInQalyubia,
  OUT_OF_AREA_MSG,
  minutesOnly,
  reverseGeocode,
  rideTypeLabel,
  watchPosition,
} from "../lib/geo";
import { WALLET_INSUFFICIENT_MSG, availableWalletBalance } from "../lib/finance";
import { createPricedRide, quoteRidePrice } from "../lib/pricing";

const OPEN_WALLET_STATUSES = ["requested", "scheduled", "accepted", "arrived", "in_progress"];

function mapRideError(error, fallback) {
  const msg = error?.message || "";
  if (/رصيد المحفظة غير كاف/.test(msg)) return WALLET_INSUFFICIENT_MSG;
  return msg || fallback;
}

const RideContext = createContext(null);

const DEFAULT_TYPES = [
  { id: "economy", label: "عربية عادية", seats: 4, base_fare: 16, per_km: 5.25, per_min: 0.32 },
  { id: "comfort", label: "عربية فاخرة", seats: 4, base_fare: 24, per_km: 7.6, per_min: 0.5 },
  { id: "masseya", label: "عربية مميزة", seats: 4, base_fare: 19, per_km: 6.15, per_min: 0.4 },
  { id: "tuktuk", label: "توكتوك", seats: 3, base_fare: 10, per_km: 3.45, per_min: 0.18 },
  { id: "motorcycle", label: "موتوسيكل", seats: 1, base_fare: 9, per_km: 3.1, per_min: 0.15 },
  { id: "scooter", label: "سكوتر", seats: 1, base_fare: 8, per_km: 2.85, per_min: 0.12 },
];

export function RideProvider({ children }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const locationPathRef = useRef(location.pathname);
  locationPathRef.current = location.pathname;
  const [pickup, setPickup] = useState(null);
  const [destination, setDestination] = useState(null);
  const [stops, setStops] = useState([]);
  const [selectedRide, setSelectedRide] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [activeRide, setActiveRide] = useState(null);
  const [driver, setDriver] = useState(null);
  const [rideTypes, setRideTypes] = useState(DEFAULT_TYPES);
  const [pricingQuotes, setPricingQuotes] = useState({});
  const [route, setRoute] = useState(null);
  const [savedPlaces, setSavedPlaces] = useState([]);
  const [locationError, setLocationError] = useState("");
  const [gpsReady, setGpsReady] = useState(false);
  const [walletBalance, setWalletBalance] = useState(0);
  const [heldWalletFare, setHeldWalletFare] = useState(0);
  const activeRideRef = useRef(null);
  const lastGeoRef = useRef({ lat: null, lng: null, at: 0 });

  // نشارك موقع الراكب الحي مع الكابتن أثناء الطلب والاقتراب (يتوقف عند بدء الرحلة)
  const liveShareStatus = activeRide?.status;
  const liveShareId = activeRide?.id;
  useEffect(() => {
    if (!liveShareId || !["requested", "accepted", "arrived"].includes(liveShareStatus)) return undefined;
    let last = 0;
    const stop = watchPosition(
      (coords) => {
        const now = Date.now();
        if (now - last < 5000 || coords?.lat == null) return;
        last = now;
        supabase.rpc("rider_update_live_location", { p_ride_id: liveShareId, p_lat: coords.lat, p_lng: coords.lng }).then(() => {}, () => {});
      },
      () => {}
    );
    return stop;
  }, [liveShareId, liveShareStatus]);

  useEffect(() => {
    activeRideRef.current = activeRide;
  }, [activeRide]);

  // استرجاع الرحلة الجارية لو الراكب قفل التطبيق ورجع (أو رجع للصفحة الرئيسية)
  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;
    async function restore() {
      if (activeRideRef.current) return;
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from("rides")
        .select("*")
        .eq("rider_id", user.id)
        .in("status", ["requested", "accepted", "arriving", "arrived", "in_progress"])
        .order("requested_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled || !data || activeRideRef.current) return;
      if (data.status === "requested" && data.requested_at < since) return;
      setActiveRide(data);
      activeRideRef.current = data;
      setPickup({ lat: data.pickup_lat, lng: data.pickup_lng, label: data.pickup_address || "نقطة الالتقاء", address: data.pickup_address, manual: true });
      setDestination({ lat: data.dropoff_lat, lng: data.dropoff_lng, label: data.dropoff_address || "الوجهة", address: data.dropoff_address });
      if (data.driver_id) refreshDriver(data.driver_id);
      const here = locationPathRef.current;
      const target = data.status === "requested" ? "/finding-driver" : data.status === "in_progress" ? "/trip-progress" : "/confirm-pickup";
      if (["/", "/home", "/splash", ""].includes(here) && here !== target) navigate(target, { replace: true });
    }
    restore();
    const onVisible = () => { if (document.visibilityState === "visible") restore(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", onVisible); };
  }, [user?.id]);

  async function applyGps(coords, { geocode = true } = {}) {
    if (!coords?.lat || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return;
    setGpsReady(true);
    setLocationError("");
    if (activeRideRef.current) return;
    setPickup((prev) => {
      if (prev?.manual) return { ...prev, accuracy: coords.accuracy };
      return {
        ...prev,
        lat: coords.lat,
        lng: coords.lng,
        accuracy: coords.accuracy,
        label: prev?.label && prev.label !== "جاري تحديد موقعك..." ? prev.label : "موقعك الحالي",
      };
    });
    if (!geocode) return;
    const last = lastGeoRef.current;
    const moved = !last.lat || haversineKm(last, coords) >= 0.05;
    if (!moved && Date.now() - last.at < 30000) return;
    lastGeoRef.current = { lat: coords.lat, lng: coords.lng, at: Date.now() };
    try {
      const place = await reverseGeocode(coords.lat, coords.lng);
      setPickup((prev) => (prev?.manual ? prev : { ...place, accuracy: coords.accuracy }));
    } catch {
      setPickup((prev) =>
        prev?.manual ? prev : { label: "موقعك الحالي", address: "", lat: coords.lat, lng: coords.lng }
      );
    }
  }

  async function refreshLocation() {
    setLocationError("");
    try {
      const coords = await getCurrentCoords();
      await applyGps(coords, { geocode: true });
    } catch (err) {
      setGpsReady(false);
      setLocationError(geoErrorMessage(err));
    }
  }

  useEffect(() => {
    const stop = watchPosition(
      (coords) => applyGps(coords, { geocode: true }),
      (err) => {
        setGpsReady(false);
        setLocationError(geoErrorMessage(err));
        // بدون إذن الموقع: موقع افتراضي في بنها حتى تعمل الخريطة والكباتن القريبون
        setPickup((prev) => (prev?.lat ? prev : { ...DEFAULT_LOCATION }));
      }
    );
    return stop;
  }, []);

  useEffect(() => {
    supabase
      .from("ride_types")
      .select("*")
      .then(({ data }) => {
        if (!data?.length) return;
        const mapped = data.map((t) => ({ ...t, label: rideTypeLabel(t.id, t.label) }));
        const hasMotorcycle = mapped.some((t) => t.id === "motorcycle");
        setRideTypes(hasMotorcycle ? mapped : [...mapped, DEFAULT_TYPES.find((t) => t.id === "motorcycle")]);
      });
  }, []);

  async function refreshWallet() {
    if (!user?.id) {
      setWalletBalance(0);
      setHeldWalletFare(0);
      return { balance: 0, held: 0, available: 0 };
    }
    const [{ data: wallet }, { data: heldRows }] = await Promise.all([
      supabase.from("wallets").select("balance").eq("user_id", user.id).maybeSingle(),
      supabase
        .from("rides")
        .select("fare")
        .eq("rider_id", user.id)
        .eq("payment_method", "wallet")
        .in("status", OPEN_WALLET_STATUSES),
    ]);
    const balance = Number(wallet?.balance) || 0;
    const held = (heldRows || []).reduce((sum, row) => sum + (Number(row.fare) || 0), 0);
    setWalletBalance(balance);
    setHeldWalletFare(held);
    return { balance, held, available: availableWalletBalance(balance, held) };
  }

  async function assertWalletCanPay(fare) {
    const amount = Number(fare) || 0;
    const { error } = await supabase.rpc("assert_wallet_can_pay", {
      p_rider_id: user.id,
      p_fare: amount,
    });
    if (!error) return;
    if (/could not find the function|schema cache|does not exist/i.test(error.message || "")) {
      const snapshot = await refreshWallet();
      if (snapshot.available < amount) throw new Error(WALLET_INSUFFICIENT_MSG);
      return;
    }
    throw new Error(mapRideError(error, WALLET_INSUFFICIENT_MSG));
  }

  useEffect(() => {
    if (!user) {
      setSavedPlaces([]);
      setWalletBalance(0);
      setHeldWalletFare(0);
      return;
    }
    supabase
      .from("saved_places")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .then(({ data }) => setSavedPlaces(data || []));

    supabase
      .from("payment_methods")
      .select("*")
      .eq("user_id", user.id)
      .then(({ data }) => {
        const def = data?.find((m) => m.is_default);
        if (def) setPaymentMethod(def.type);
      });

    refreshWallet();
  }, [user]);

  useEffect(() => {
    if (!pickup?.lat || !destination?.lat) {
      setRoute(null);
      return undefined;
    }
    let cancelled = false;
    getRoute(pickup, destination, stops).then((r) => {
      if (!cancelled) setRoute(r);
    });
    return () => {
      cancelled = true;
    };
  }, [pickup, destination, stops]);

  useEffect(() => {
    if (!pickup?.lat || !destination?.lat || !route?.distanceKm || !rideTypes.length) {
      setPricingQuotes({});
      return undefined;
    }
    let cancelled = false;
    Promise.all(rideTypes.map(async (type) => {
      try {
        const quote = await quoteRidePrice({
          pickup,
          destination,
          distanceKm: route.distanceKm,
          durationMinutes: route.durationMin,
          rideType: type.id,
        });
        return [type.id, quote];
      } catch {
        return [type.id, null];
      }
    })).then((rows) => {
      if (!cancelled) setPricingQuotes(Object.fromEntries(rows.filter(([, quote]) => quote)));
    });
    return () => { cancelled = true; };
  }, [pickup?.lat, pickup?.lng, destination?.lat, destination?.lng, route?.distanceKm, route?.durationMin, rideTypes]);

  const rideOptions = useMemo(() => {
    const distanceKm = route?.distanceKm || 0;
    const durationMin = route?.durationMin || 0;
    const options = rideTypes.map((t) => {
      const profile = getFareProfile(t);
      return {
        ...t,
        label: rideTypeLabel(t.id, profile.label || t.label),
        eta: minutesOnly(Math.max(2, Math.round((durationMin || 8) * 0.18) + 2 + (profile.etaBias || 0))),
        price: Number(pricingQuotes[t.id]?.passenger_total) || calcFare(t, distanceKm, durationMin),
        pricing: pricingQuotes[t.id] || null,
        cta: profile.cta || "اطلب الآن",
        distanceKm,
        durationMin,
      };
    });
    // لا شارات مخترعة: السعر يأتي من الخادم فقط
    return options.map((o) => ({ ...o, badge: null }));
  }, [rideTypes, route, pricingQuotes]);

  async function refreshDriver(driverId) {
    if (!driverId) {
      setDriver(null);
      return null;
    }
    const { data } = await supabase.from("drivers").select("*").eq("id", driverId).maybeSingle();
    setDriver(data || null);
    return data;
  }

  async function requestRide({ scheduledAt } = {}) {
    if (!user?.id) throw new Error("سجّل الدخول أولاً");
    if (!destination?.lat) throw new Error("حدد الوجهة أولاً");
    if (!isInQalyubia(pickup?.lat, pickup?.lng) || !isInQalyubia(destination?.lat, destination?.lng)) {
      throw new Error(OUT_OF_AREA_MSG);
    }
    const option = rideOptions.find((item) => item.id === selectedRide?.id) || rideOptions[0];
    if (!option) throw new Error("اختر نوع الرحلة");

    if (paymentMethod === "wallet") {
      await assertWalletCanPay(option.price);
    }

    const data = await createPricedRide({
      pickup,
      destination,
      pickupAddress: pickup?.address || pickup?.label,
      dropoffAddress: destination?.address || destination?.label,
      rideType: option.id,
      distanceKm: route?.distanceKm,
      durationMinutes: route?.durationMin,
      paymentMethod,
      scheduledAt,
    });
    if (!data) throw new Error("تعذر إنشاء الرحلة المحسوبة");

    if (stops.length && data?.id) {
      await supabase.from("ride_stops").insert(
        stops.map((s, i) => ({
          ride_id: data.id,
          label: s.label || s.address,
          lat: s.lat,
          lng: s.lng,
          wait_minutes: s.waitMinutes || 10,
          stop_order: i + 1,
        }))
      );
    }

    setActiveRide(data);
    activeRideRef.current = data;
    if (data.driver_id) await refreshDriver(data.driver_id);
    await refreshWallet();
    return data;
  }

  async function updateRideStatus(status, extra = {}) {
    if (!activeRide?.id) return null;
    // All ride changes go through server functions (the database does not allow direct edits).
    let error = null;
    if (status === "in_progress") {
      ({ error } = await supabase.rpc("rider_start_ride", { p_ride_id: activeRide.id }));
    } else if (status === "completed") {
      ({ error } = await supabase.rpc("rider_complete_ride", { p_ride_id: activeRide.id }));
      // already completed by the captain is fine
      if (error && /لا يمكن إنهاء الرحلة/.test(error.message || "")) error = null;
      if (!error && extra.rider_rating) {
        await supabase.rpc("rate_captain", { p_ride_id: activeRide.id, p_rating: extra.rider_rating });
      }
    } else if (status === "cancelled") {
      ({ error } = await supabase.rpc("rider_cancel_ride", { p_ride_id: activeRide.id }));
    }
    if (error) throw new Error(mapRideError(error, "تعذر تحديث الرحلة"));
    const { data } = await supabase.from("rides").select("*").eq("id", activeRide.id).maybeSingle();
    if (!data) throw new Error("تعذر تحديث الرحلة: الرحلة غير موجودة");
    setActiveRide(data);
    activeRideRef.current = data;
    if (status === "completed" || status === "cancelled") await refreshWallet();
    return data;
  }

  async function cancelRide() {
    if (activeRide?.id) {
      const { error } = await supabase.rpc("rider_cancel_ride", { p_ride_id: activeRide.id });
      // لو الرحلة اتقفلت قبل كده (مثلاً انتهت) نكمل عادي، غير كده نظهر الخطأ ولا نخفي الرحلة
      if (error && !/لا يمكن إلغاء الرحلة/.test(error.message || "")) throw new Error(error.message || "تعذر إلغاء الطلب، جرّب تاني");
    }
    setActiveRide(null);
    activeRideRef.current = null;
    setDriver(null);
    await refreshWallet();
  }

  async function savePlace({ label, place }) {
    if (!user?.id || !place) return;
    const row = {
      user_id: user.id,
      label,
      name: place.label,
      address: place.address,
      lat: place.lat,
      lng: place.lng,
    };
    const { data, error } = await supabase.from("saved_places").insert(row).select().single();
    if (!error && data) setSavedPlaces((list) => [data, ...list.filter((p) => p.label !== label)]);
    return data;
  }

  const value = {
    rideOptions,
    pickup,
    setPickup,
    destination,
    setDestination,
    stops,
    setStops,
    selectedRide,
    setSelectedRide,
    paymentMethod,
    setPaymentMethod,
    activeRide,
    setActiveRide,
    driver,
    setDriver,
    route,
    savedPlaces,
    locationError,
    gpsReady,
    walletBalance,
    heldWalletFare,
    walletAvailable: availableWalletBalance(walletBalance, heldWalletFare),
    refreshLocation,
    refreshWallet,
    requestRide,
    updateRideStatus,
    cancelRide,
    refreshDriver,
    savePlace,
  };

  return <RideContext.Provider value={value}>{children}</RideContext.Provider>;
}

export function useRide() {
  const ctx = useContext(RideContext);
  if (!ctx) throw new Error("useRide must be used inside RideProvider");
  return ctx;
}
