import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { formatDistance, formatMinutes, QALYUBIA_MAX_BOUNDS } from "../lib/geo";

const TILE_LAYERS = [
  {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attr: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  {
    url: "https://tile.openstreetmap.de/{z}/{x}/{y}.png",
    attr: "&copy; OpenStreetMap",
  },
  {
    url: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    attr: "&copy; OpenStreetMap &copy; CARTO",
  },
];

function pointKey(point) {
  if (!point || point.lat == null || point.lng == null) return "";
  return `${Number(point.lat).toFixed(5)},${Number(point.lng).toFixed(5)}`;
}

function samePoint(a, b) {
  return pointKey(a) === pointKey(b);
}

function routePathKey(path) {
  if (!path || path.length < 2) return "";
  const a = path[0];
  const b = path[path.length - 1];
  const lat0 = Number(Array.isArray(a) ? a[0] : a.lat).toFixed(4);
  const lng0 = Number(Array.isArray(a) ? a[1] : a.lng).toFixed(4);
  const lat1 = Number(Array.isArray(b) ? b[0] : b.lat).toFixed(4);
  const lng1 = Number(Array.isArray(b) ? b[1] : b.lng).toFixed(4);
  return `${path.length}:${lat0},${lng0}:${lat1},${lng1}`;
}

// مسار طويل (آلاف النقاط) يثقل الموبايل: نخفف النقاط لحد ~250 مع الإبقاء على الأول والأخير
function thinPath(path) {
  if (!path || path.length <= 250) return path;
  const step = Math.ceil(path.length / 250);
  const out = [];
  for (let i = 0; i < path.length; i += step) out.push(path[i]);
  out.push(path[path.length - 1]);
  return out;
}

function pinsKey(pins) {
  if (!pins?.length) return "";
  return pins.map((p) => `${p.id}:${pointKey(p)}`).join("|");
}

function pinIcon(color, label, live) {
  const pulse = live
    ? `<span style="position:absolute;inset:-7px;border-radius:50%;border:2px solid ${color};opacity:.4;animation:sd-pulse 1.6s ease-out infinite"></span>`
    : "";
  return L.divIcon({
    className: "sd-marker",
    html: `<div style="position:relative;width:30px;height:30px;">
      ${pulse}
      <div style="
        width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);
        background:${color};border:2px solid #fff;box-shadow:0 4px 10px rgba(15,23,42,.28);
        display:flex;align-items:center;justify-content:center;">
        <span style="transform:rotate(45deg);color:#fff;font:700 11px Cairo,sans-serif">${label || ""}</span>
      </div>
    </div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
  });
}

function userDotIcon() {
  return L.divIcon({
    className: "sd-marker",
    html: `<div class="sd-user-dot">
      <span class="sd-user-dot-pulse"></span>
      <span class="sd-user-dot-core"></span>
    </div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

// أيقونة المركبة: دائرة ثابتة فيها شكل المركبة + سهم صغير بيلف حسب اتجاه الحركة.
// (الإيموجي نفسه مش بيلف، لأن شكله بيبص لجنب فكان بيظهر مقلوب أو معكوس)
function vehicleMarkerHtml(type, heading, size, color) {
  const rot = Number.isFinite(Number(heading)) ? Number(heading) : 0;
  const glyph = vehicleGlyph(type);
  const inner = Math.round(size * 0.72);
  const font = Math.round(size * 0.42);
  return `<div style="position:relative;width:${size}px;height:${size}px;filter:drop-shadow(0 3px 7px rgba(15,23,42,.35))">
    <div class="sd-rot" data-rot="${rot}" style="position:absolute;inset:0;transform:rotate(${rot}deg);transition:transform .6s linear">
      <svg width="${size}" height="${size}" viewBox="0 0 40 40" fill="none">
        <path d="M20 0l9.5 12.5h-19z" fill="${color}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
      </svg>
    </div>
    <div style="position:absolute;left:50%;top:50%;width:${inner}px;height:${inner}px;margin:-${inner / 2}px 0 0 -${inner / 2}px;border-radius:50%;
      background:${color};border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:${font}px;line-height:1">${glyph}</div>
  </div>`;
}

function carIcon(heading, type) {
  return L.divIcon({
    className: "sd-marker",
    html: vehicleMarkerHtml(type || "car", heading, 46, "#1d4ed8"),
    iconSize: [46, 46],
    iconAnchor: [23, 23],
  });
}

const VEHICLE_GLYPHS = {
  car: "🚗", economy: "🚗", saver: "🚗", comfort: "🚗", masseya: "🚗",
  tuktuk: "🛺", motorcycle: "🏍️", moto: "🏍️", scooter: "🛵",
};

function vehicleGlyph(type) {
  return VEHICLE_GLYPHS[String(type || "").toLowerCase()] || "🚗";
}

// أيقونة كابتن قريب (قبل الطلب)
function nearbyCarIcon(type, heading) {
  return L.divIcon({
    className: "sd-marker",
    html: vehicleMarkerHtml(type, heading, 36, "#475569"),
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

// أيقونة الكابتن المعيّن لغير السيارة (توك توك / موتوسيكل / سكوتر)
function driverVehicleIcon(type, heading) {
  return carIcon(heading, type);
}

function isCarType(type) {
  const g = vehicleGlyph(type);
  return g === "🚗";
}

// يلف السهم بأقصر طريق (من غير لفة كاملة عند 359 -> 1) بدون إعادة إنشاء الأيقونة
function turnMarker(marker, heading) {
  const el = marker?.getElement?.()?.querySelector?.(".sd-rot");
  if (!el || !Number.isFinite(Number(heading))) return false;
  const prev = Number(el.dataset.rot || 0);
  let delta = ((Number(heading) - prev) % 360 + 540) % 360 - 180;
  const next = prev + delta;
  el.dataset.rot = String(next);
  el.style.transform = `rotate(${next}deg)`;
  return true;
}

function requestIcon(label) {
  return L.divIcon({
    className: "sd-marker",
    html: `<div class="sd-ride-pin">${label || "طلب"}</div>`,
    iconSize: [54, 28],
    iconAnchor: [27, 28],
  });
}

export default function MapView({
  height = 220,
  pickup,
  destination,
  driver,
  path,
  userLocation,
  follow = false,
  fill = false,
  fitPadding,
  locate = false,
  onLocate,
  children,
  interactive = true,
  onMapClick,
  onPickupDrag,
  onDestinationDrag,
  ridePins,
  onRidePinClick,
  showAccuracy = false,
  showRecenter = false,
  routeInfo,
  showControls = true,
  onFollowChange,
  routeColor = "#059669",
  routeGlowColor = "#6ee7b7",
  routeWeight = 5,
  enableRotation = false,
  orientToVehicle = false,
  nearbyCaptains = [],
  secondaryPath = null,
  driverType = null,
}) {
  const wrapRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({
    markers: null,
    pins: null,
    route: null,
    routeGlow: null,
    pickup: null,
    destination: null,
    driver: null,
    user: null,
    accuracy: null,
  });
  const lastFitRef = useRef("");
  const lastBoundsRef = useRef(null);
  const followRef = useRef(follow);
  const clickRef = useRef(onMapClick);
  const pickupDragRef = useRef(onPickupDrag);
  const destDragRef = useRef(onDestinationDrag);
  const pinClickRef = useRef(onRidePinClick);
  const pointsRef = useRef({ pickup, destination, driver, path, userLocation, ridePins, secondaryPath });
  const animationRef = useRef(null);
  const captainsRef = useRef(new Map());
  const followEnabledRef = useRef(Boolean(follow));
  const rotationRef = useRef(0);
  const rotationInitializedRef = useRef(false);
  const userControlRef = useRef(false);
  const [userControl, setUserControl] = useState(false);
  const [isFollowing, setIsFollowing] = useState(Boolean(follow));
  
  followRef.current = follow && followEnabledRef.current;
  clickRef.current = onMapClick;
  pickupDragRef.current = onPickupDrag;
  destDragRef.current = onDestinationDrag;
  pinClickRef.current = onRidePinClick;
  pointsRef.current = { pickup, destination, driver, path, userLocation, ridePins, secondaryPath };

  const pickupKey = pointKey(pickup);
  const destinationKey = pointKey(destination);
  const driverKey = pointKey(driver);
  const userKey = pointKey(userLocation);
  const pathKey = routePathKey(path);
  const requestsKey = pinsKey(ridePins);
  const secondaryKey = routePathKey(secondaryPath);
  const headingKey = Number.isFinite(driver?.heading) ? Math.round(driver.heading) : 0;

  useEffect(() => {
    if (!wrapRef.current || mapRef.current) return undefined;
    const center = userLocation || pickup || driver || { lat: 30.466, lng: 31.185 };
    const map = L.map(wrapRef.current, {
      zoomControl: false,
      preferCanvas: true,
      attributionControl: true,
      minZoom: 10,
      maxBounds: QALYUBIA_MAX_BOUNDS,
      maxBoundsViscosity: 0.85,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive,
      boxZoom: interactive,
      keyboard: interactive,
    }).setView([Number(center.lat) || 30.466, Number(center.lng) || 31.185], 16);
    const first = TILE_LAYERS[0];
    const tiles = L.tileLayer(first.url, {
      attribution: first.attr,
      maxZoom: 20,
      detectRetina: true,
    }).addTo(map);
    let tileIndex = 0;
    tiles.on("tileerror", () => {
      if (tileIndex >= TILE_LAYERS.length - 1) return;
      tileIndex += 1;
      const next = TILE_LAYERS[tileIndex];
      L.tileLayer(next.url, { attribution: next.attr, maxZoom: 19 }).addTo(map);
    });
    // خريطة فيكتور (OpenFreeMap Liberty) بأسماء عربية. لو فشلت أو الجهاز مش بيدعم WebGL، تفضل خريطة OSM العادية.
    let glLayer = null;
    let disposed = false;
    (async () => {
      try {
        const test = document.createElement("canvas");
        if (!(test.getContext("webgl2") || test.getContext("webgl"))) return;
        const res = await fetch("https://tiles.openfreemap.org/styles/liberty");
        if (!res.ok) return;
        const style = await res.json();
        const arabic = ["coalesce", ["get", "name:ar"], ["get", "name"]];
        for (const layer of style.layers || []) {
          if (layer.layout && layer.layout["text-field"]) layer.layout["text-field"] = arabic;
        }
        const ml = await import("maplibre-gl");
        const maplibregl = ml.default || ml;
        window.maplibregl = maplibregl;
        window.L = L;
        await import("maplibre-gl/dist/maplibre-gl.css");
        await import("@maplibre/maplibre-gl-leaflet");
        try {
          maplibregl.setRTLTextPlugin("/rtl-text.js", null, true);
        } catch {}
        if (disposed || !mapRef.current) return;
        glLayer = L.maplibreGL({ style, padding: 0.1, interactive: false, attributionControl: false });
        glLayer.addTo(map);
        const gm = glLayer.getMaplibreMap();
        let failures = 0;
        gm.on("error", () => {
          failures += 1;
        });
        gm.once("load", () => {
          if (disposed) return;
          if (map.hasLayer(tiles)) map.removeLayer(tiles);
          map.attributionControl?.addAttribution('&copy; <a href="https://openfreemap.org">OpenFreeMap</a> &copy; OpenMapTiles &copy; OpenStreetMap');
        });
        setTimeout(() => {
          if (disposed || !glLayer) return;
          if (!gm.loaded() && failures > 0) {
            map.removeLayer(glLayer);
            glLayer = null;
          }
        }, 12000);
      } catch {
        /* نكمل بخريطة OSM */
      }
    })();
    layersRef.current.disposeGl = () => {
      disposed = true;
      try { if (glLayer) map.removeLayer(glLayer); } catch {}
    };
    layersRef.current.markers = L.layerGroup().addTo(map);
    layersRef.current.pins = L.layerGroup().addTo(map);
    mapRef.current = map;

    if (orientToVehicle && Number.isFinite(Number(driver?.heading))) {
      rotationRef.current = -Number(driver.heading);
      rotationInitializedRef.current = true;
    }
    const syncRotation = () => {
      const pane = map.getPane("mapPane");
      if (!pane) return;
      const base = (pane.style.transform || "").replace(/\srotate\([^)]*\)/g, "");
      const radians = (rotationRef.current * Math.PI) / 180;
      const coverScale = Math.max(1, Math.abs(Math.cos(radians)) + Math.abs(Math.sin(radians)) + 0.04);
      pane.style.transformOrigin = "center center";
      pane.style.transform = `${base} scale(${coverScale}) rotate(${rotationRef.current}deg)`;
    };
    map.on("move zoom", syncRotation);
    syncRotation();

    let rotationGesture = null;
    const touchAngle = (touches) => {
      const a = touches[0];
      const b = touches[1];
      return (Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * 180) / Math.PI;
    };
    const onTouchStart = (event) => {
      if (!orientToVehicle || event.touches.length !== 2) return;
      rotationGesture = { startAngle: touchAngle(event.touches), startRotation: rotationRef.current };
    };
    const onTouchMove = (event) => {
      if (!rotationGesture || event.touches.length !== 2) return;
      rotationRef.current = rotationGesture.startRotation + touchAngle(event.touches) - rotationGesture.startAngle;
      syncRotation();
    };
    const onTouchEnd = () => {
      rotationGesture = null;
    };
    // أول ما المستخدم يلمس الخريطة نوقف أي تحريك أو تكبير تلقائي
    const takeControl = () => {
      if (!interactive || userControlRef.current) return;
      userControlRef.current = true;
      followEnabledRef.current = false;
      setIsFollowing(false);
      setUserControl(true);
    };
    wrapRef.current.addEventListener("pointerdown", takeControl, { passive: true });
    wrapRef.current.addEventListener("wheel", takeControl, { passive: true });
    wrapRef.current.addEventListener("touchstart", onTouchStart, { passive: true });
    wrapRef.current.addEventListener("touchmove", onTouchMove, { passive: true });
    wrapRef.current.addEventListener("touchend", onTouchEnd, { passive: true });

    map.on("click", (e) => {
      if (!clickRef.current) return;
      clickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
    });

    map.on("dragstart", () => {
      if (!followEnabledRef.current) return;
      followEnabledRef.current = false;
      setIsFollowing(false);
      onFollowChange?.(false);
    });

    const resize = () => map.invalidateSize({ animate: false });
    const ro = new ResizeObserver(resize);
    ro.observe(wrapRef.current);
    window.addEventListener("resize", resize);
    const t1 = setTimeout(resize, 80);
    const t2 = setTimeout(resize, 400);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", resize);
      wrapRef.current?.removeEventListener("pointerdown", takeControl);
      wrapRef.current?.removeEventListener("wheel", takeControl);
      wrapRef.current?.removeEventListener("touchstart", onTouchStart);
      wrapRef.current?.removeEventListener("touchmove", onTouchMove);
      wrapRef.current?.removeEventListener("touchend", onTouchEnd);
      ro.disconnect();
      captainsRef.current.forEach((entry) => {
        if (entry.anim) cancelAnimationFrame(entry.anim);
      });
      captainsRef.current.clear();
      layersRef.current.disposeGl?.();
      map.remove();
      mapRef.current = null;
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !orientToVehicle || rotationInitializedRef.current) return;
    if (!Number.isFinite(Number(driver?.heading))) return;
    rotationRef.current = -Number(driver.heading);
    rotationInitializedRef.current = true;
    const pane = map.getPane("mapPane");
    if (!pane) return;
    const base = (pane.style.transform || "").replace(/\srotate\([^)]*\)/g, "");
    const radians = (rotationRef.current * Math.PI) / 180;
    const coverScale = Math.max(1, Math.abs(Math.cos(radians)) + Math.abs(Math.sin(radians)) + 0.04);
    pane.style.transformOrigin = "center center";
    pane.style.transform = `${base} scale(${coverScale}) rotate(${rotationRef.current}deg)`;
  }, [orientToVehicle, headingKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const toggle = interactive ? "enable" : "disable";
    map.dragging[toggle]();
    map.scrollWheelZoom[toggle]();
    map.doubleClickZoom[toggle]();
    map.touchZoom[toggle]();
  }, [interactive]);

  useEffect(() => {
    followEnabledRef.current = Boolean(follow);
    setIsFollowing(Boolean(follow));
  }, [follow]);

  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    if (!map || !layers.markers) return;
    const { pickup, destination, driver, path, userLocation, ridePins, secondaryPath } = pointsRef.current;

    function upsert(kind, point, icon, draggable, onDrag) {
      if (!point || point.lat == null || point.lng == null) {
        if (layers[kind]) {
          layers.markers.removeLayer(layers[kind]);
          layers[kind] = null;
        }
        return;
      }
      const latlng = [point.lat, point.lng];
      if (layers[kind]) {
        if (kind === "driver" && !samePoint(layers[kind].getLatLng(), point)) {
          if (animationRef.current) cancelAnimationFrame(animationRef.current);
          const from = layers[kind].getLatLng();
          const startedAt = performance.now();
          const duration = 900;
          const animate = (now) => {
            const progress = Math.min(1, (now - startedAt) / duration);
            const eased = progress * (2 - progress);
            layers[kind].setLatLng([
              from.lat + (Number(point.lat) - from.lat) * eased,
              from.lng + (Number(point.lng) - from.lng) * eased,
            ]);
            if (progress < 1) animationRef.current = requestAnimationFrame(animate);
            else animationRef.current = null;
          };
          animationRef.current = requestAnimationFrame(animate);
        } else {
          layers[kind].setLatLng(latlng);
        }
        if (kind === "driver") {
          const typeKey = `${driverType || "car"}`;
          if (layers.driverTypeKey !== typeKey) {
            layers.driverTypeKey = typeKey;
            layers[kind].setIcon(icon);
          } else {
            turnMarker(layers[kind], driver?.heading);
          }
        } else {
          layers[kind].setIcon(icon);
        }
        if (draggable) layers[kind].dragging?.enable();
        else layers[kind].dragging?.disable();
      } else {
        const marker = L.marker(latlng, { icon, draggable: Boolean(draggable), autoPan: true });
        if (onDrag) {
          marker.on("dragend", (e) => {
            const pos = e.target.getLatLng();
            onDrag({ lat: pos.lat, lng: pos.lng });
          });
        }
        marker.addTo(layers.markers);
        layers[kind] = marker;
      }
    }

    const gpsPoint = userLocation && userLocation.lat != null ? userLocation : null;
    const showUserDot = gpsPoint && !samePoint(gpsPoint, pickup) && !samePoint(gpsPoint, driver);
    upsert("user", showUserDot ? gpsPoint : null, userDotIcon(), false);
    upsert(
      "pickup",
      pickup,
      pinIcon("#059669", "أ", false),
      Boolean(pickupDragRef.current),
      (pt) => pickupDragRef.current?.(pt)
    );
    upsert(
      "destination",
      destination,
      pinIcon("#dc2626", "ب", false),
      Boolean(destDragRef.current),
      (pt) => destDragRef.current?.(pt)
    );
    const driverIcon = carIcon(driver?.heading, driverType);
    upsert("driver", driver, driverIcon, false);

    if (showAccuracy && gpsPoint?.accuracy > 8 && gpsPoint.accuracy < 250) {
      if (layers.accuracy) {
        layers.accuracy.setLatLng([gpsPoint.lat, gpsPoint.lng]);
        layers.accuracy.setRadius(gpsPoint.accuracy);
      } else {
        layers.accuracy = L.circle([gpsPoint.lat, gpsPoint.lng], {
          radius: gpsPoint.accuracy,
          color: "#2563eb",
          weight: 1,
          fillColor: "#3b82f6",
          fillOpacity: 0.12,
        }).addTo(map);
      }
    } else if (layers.accuracy) {
      map.removeLayer(layers.accuracy);
      layers.accuracy = null;
    }

    if (path?.length > 1) {
      if (layers.route && layers.routeGlow) {
        // لا نعيد رسم المسار الطويل مع كل تحديث GPS، فقط لما يتغير المسار فعلاً
        if (layers.pathKey !== pathKey) {
          const light = thinPath(path);
          layers.routeGlow.setLatLngs(light);
          layers.route.setLatLngs(light);
          layers.pathKey = pathKey;
        }
        layers.routeGlow.setStyle({ color: routeGlowColor, weight: routeWeight + 9 });
        layers.route.setStyle({ color: routeColor, weight: routeWeight });
      } else {
        if (layers.route) map.removeLayer(layers.route);
        if (layers.routeGlow) map.removeLayer(layers.routeGlow);
        layers.pathKey = pathKey;
        layers.routeGlow = L.polyline(thinPath(path), {
          color: routeGlowColor,
          weight: routeWeight + 9,
          opacity: 0.55,
          lineCap: "round",
          lineJoin: "round",
        }).addTo(map);
        layers.route = L.polyline(thinPath(path), {
          color: routeColor,
          weight: routeWeight,
          opacity: 0.98,
          lineCap: "round",
          lineJoin: "round",
        }).addTo(map);
      }
    } else if (layers.route || layers.routeGlow) {
      if (layers.route) map.removeLayer(layers.route);
      if (layers.routeGlow) map.removeLayer(layers.routeGlow);
      layers.route = null;
      layers.routeGlow = null;
    }

    // مسار ثانوي باهت (مثل مسار الوجهة أثناء قدوم الكابتن، أو الجزء المقطوع من الرحلة)
    if (secondaryPath?.length > 1) {
      if (layers.secondary) {
        layers.secondary.setLatLngs(secondaryPath);
      } else {
        layers.secondary = L.polyline(secondaryPath, {
          color: "#94a3b8",
          weight: 4,
          opacity: 0.65,
          dashArray: "1 8",
          lineCap: "round",
          lineJoin: "round",
        }).addTo(map);
      }
    } else if (layers.secondary) {
      map.removeLayer(layers.secondary);
      layers.secondary = null;
    }

    layers.pins.clearLayers();
    (ridePins || []).forEach((pin) => {
      if (pin.lat == null || pin.lng == null) return;
      const marker = L.marker([pin.lat, pin.lng], {
        icon: requestIcon(pin.label || "طلب"),
      });
      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        pinClickRef.current?.(pin);
      });
      marker.addTo(layers.pins);
    });

    const pad = fitPadding || { padding: [48, 48] };
    // لا نعيد fitBounds مع كل تحديث GPS حتى يحتفظ الكابتن بمستوى التكبير
    // والتحريك اليدوي الذي اختاره أثناء الرحلة.
    const fitKey = `${pickupKey}|${destinationKey}|${pathKey}|${requestsKey}|${JSON.stringify(pad)}`;
    if (userControlRef.current) {
      lastFitRef.current = fitKey;
    } else if (fitKey !== lastFitRef.current) {
      lastFitRef.current = fitKey;
      const bounds = [];
      if (pickup?.lat != null) bounds.push([pickup.lat, pickup.lng]);
      if (destination?.lat != null) bounds.push([destination.lat, destination.lng]);
      if (path?.length > 1) path.forEach((p) => bounds.push(Array.isArray(p) ? p : [p.lat, p.lng]));
      (ridePins || []).forEach((p) => {
        if (p.lat != null) bounds.push([p.lat, p.lng]);
      });
      if (!bounds.length && driver?.lat != null) bounds.push([driver.lat, driver.lng]);
      if (!bounds.length && gpsPoint) bounds.push([gpsPoint.lat, gpsPoint.lng]);
      if (bounds.length > 1) {
        lastBoundsRef.current = bounds;
        map.fitBounds(bounds, { maxZoom: 17, animate: false, ...pad });
      } else if (bounds.length === 1) {
        lastBoundsRef.current = bounds;
        map.setView(bounds[0], 16, { animate: false });
      }
      setTimeout(() => {
        map.invalidateSize({ animate: false });
        if (userControlRef.current) return;
        if (lastBoundsRef.current?.length > 1) {
          map.fitBounds(lastBoundsRef.current, { maxZoom: 17, animate: false, ...pad });
        } else if (lastBoundsRef.current?.length === 1) {
          map.setView(lastBoundsRef.current[0], 16, { animate: false });
        }
      }, 120);
    } else if (followRef.current && driver?.lat != null) {
      map.panTo([driver.lat, driver.lng], { animate: true, duration: 0.35 });
    } else if (followRef.current && gpsPoint) {
      map.panTo([gpsPoint.lat, gpsPoint.lng], { animate: true, duration: 0.35 });
    } else if (userLocation?.lat != null && !destination?.lat && !pickup?.lat) {
      map.setView([userLocation.lat, userLocation.lng], map.getZoom() || 16, { animate: true });
    }
  }, [pickupKey, destinationKey, driverKey, userKey, pathKey, requestsKey, secondaryKey, headingKey, showAccuracy, routeColor, routeGlowColor, routeWeight, driverType]);


  // مزامنة علامات الكباتن القريبين (قبل الطلب) — بدون أسماء أو بيانات، بحركة ناعمة
  const captainsSig = (nearbyCaptains || [])
    .map((c) => `${c.id}:${Number(c.lat).toFixed(5)},${Number(c.lng).toFixed(5)}:${Math.round(Number(c.heading) || 0)}:${c.type || ""}`)
    .join("|");
  const captainsLatestRef = useRef(nearbyCaptains);
  captainsLatestRef.current = nearbyCaptains;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const store = captainsRef.current;
    const seen = new Set();
    (captainsLatestRef.current || []).forEach((c) => {
      if (c.lat == null || c.lng == null) return;
      const id = String(c.id);
      seen.add(id);
      const target = [Number(c.lat), Number(c.lng)];
      const existing = store.get(id);
      if (existing) {
        const from = existing.marker.getLatLng();
        if (Math.abs(from.lat - target[0]) > 1e-6 || Math.abs(from.lng - target[1]) > 1e-6) {
          if (existing.anim) cancelAnimationFrame(existing.anim);
          const startedAt = performance.now();
          const duration = 1400;
          const animate = (now) => {
            const progress = Math.min(1, (now - startedAt) / duration);
            const eased = progress * (2 - progress);
            existing.marker.setLatLng([
              from.lat + (target[0] - from.lat) * eased,
              from.lng + (target[1] - from.lng) * eased,
            ]);
            if (progress < 1) existing.anim = requestAnimationFrame(animate);
            else existing.anim = null;
          };
          existing.anim = requestAnimationFrame(animate);
        }
        if (existing.heading !== c.heading || existing.type !== c.type) {
          existing.marker.setIcon(nearbyCarIcon(c.type, c.heading));
          existing.heading = c.heading;
          existing.type = c.type;
        }
      } else {
        const marker = L.marker(target, {
          icon: nearbyCarIcon(c.type, c.heading),
          interactive: false,
          keyboard: false,
        }).addTo(map);
        store.set(id, { marker, anim: null, heading: c.heading, type: c.type });
      }
    });
    Array.from(store.keys()).forEach((id) => {
      if (seen.has(id)) return;
      const entry = store.get(id);
      if (entry.anim) cancelAnimationFrame(entry.anim);
      map.removeLayer(entry.marker);
      store.delete(id);
    });
  }, [captainsSig]);

  function recenter() {
    const map = mapRef.current;
    const target = userLocation || driver || pickup;
    if (!map) return;
    userControlRef.current = false;
    setUserControl(false);
    if (!follow && lastBoundsRef.current?.length > 1) {
      map.fitBounds(lastBoundsRef.current, { maxZoom: 17, animate: true, ...(fitPadding || { padding: [48, 48] }) });
      return;
    }
    if (target?.lat == null) return;
    followEnabledRef.current = true;
    setIsFollowing(true);
    onFollowChange?.(true);
    map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 16), { duration: 0.45 });
  }

  function zoomIn() {
    mapRef.current?.zoomIn();
  }

  function zoomOut() {
    mapRef.current?.zoomOut();
  }

  function rotateMap(delta) {
    if (!mapRef.current) return;
    rotationRef.current = (rotationRef.current + delta + 360) % 360;
    const pane = mapRef.current.getPane("mapPane");
    if (!pane) return;
    const base = (pane.style.transform || "").replace(/\srotate\([^)]*\)/g, "");
    const radians = (rotationRef.current * Math.PI) / 180;
    const coverScale = Math.max(1, Math.abs(Math.cos(radians)) + Math.abs(Math.sin(radians)) + 0.04);
    pane.style.transformOrigin = "center center";
    pane.style.transform = `${base} scale(${coverScale}) rotate(${rotationRef.current}deg)`;
  }

  function resetRotation() {
    rotationRef.current = 0;
    const pane = mapRef.current?.getPane("mapPane");
    if (!pane) return;
    pane.style.transformOrigin = "center center";
    pane.style.transform = (pane.style.transform || "")
      .replace(/\srotate\([^)]*\)/g, "")
      .replace(/\sscale\([^)]*\)/g, "");
  }

  const cssHeight = typeof height === "number" ? `${height}px` : height;

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#d7e4dc] ${fill ? "h-full min-h-[46vh] rounded-none" : "rounded-2xl"}`}
      style={{ height: fill ? "100%" : cssHeight, minHeight: fill ? "46vh" : undefined, direction: "ltr" }}
    >
      <div ref={wrapRef} className="absolute inset-0 z-0" />
      {routeInfo?.distanceKm != null ? (
        <div className="sd-map-chip absolute top-[4.5rem] left-1/2 -translate-x-1/2 z-20 pointer-events-none">
          {formatDistance(routeInfo.distanceKm)}
          {routeInfo.durationMin != null ? ` · ${formatMinutes(routeInfo.durationMin)}` : ""}
        </div>
      ) : null}
      {locate ? (
        <button
          type="button"
          onClick={onLocate}
          className="absolute z-20 bottom-3 left-3 w-11 h-11 rounded-full bg-white shadow-card border border-black/10 flex items-center justify-center"
          aria-label="موقعي الحالي"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="3" stroke="#0b7350" strokeWidth="2" />
            <path d="M12 3v3M12 18v3M3 12h3M18 12h3" stroke="#0b7350" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      ) : null}
      {userControl && interactive ? (
        <button
          type="button"
          onClick={recenter}
          className="sd-overlay-btn absolute z-20 bottom-3 left-1/2 -translate-x-1/2 px-4 h-10 rounded-full bg-white shadow-[0_8px_20px_rgba(15,23,42,0.22)] border border-black/10 text-[12px] font-extrabold text-brand-700"
        >
          {follow ? "تتبع موقعي" : "إعادة ضبط الخريطة"}
        </button>
      ) : null}
      {showRecenter ? (
        <button
          type="button"
          onClick={recenter}
          className="sd-overlay-btn absolute bottom-3 right-3 z-20 w-11 h-11 rounded-full bg-white shadow-[0_8px_20px_rgba(15,23,42,0.18)] border border-black/5 flex items-center justify-center"
          aria-label="موقعي"
        >
          <span className="sd-gps-btn" />
        </button>
      ) : null}
      {interactive && showControls ? (
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-2" dir="ltr">
          <button type="button" onClick={zoomIn} className="sd-map-control" aria-label="تكبير الخريطة">+</button>
          <button type="button" onClick={zoomOut} className="sd-map-control" aria-label="تصغير الخريطة">−</button>
          {follow ? (
            <button
              type="button"
              onClick={recenter}
              style={{ fontSize: 11, fontWeight: 800 }}
              className={`sd-map-control ${isFollowing ? "text-brand-700" : "text-ink/50"}`}
              aria-label="إعادة تمركز الخريطة على المركبة"
            >
              {isFollowing ? "تتبع" : "مركز"}
            </button>
          ) : null}
          {enableRotation ? (
            <>
              <button type="button" onClick={() => rotateMap(-15)} className="sd-map-control text-[18px]" aria-label="تدوير الخريطة لليسار">↺</button>
              <button type="button" onClick={() => rotateMap(15)} className="sd-map-control text-[18px]" aria-label="تدوير الخريطة لليمين">↻</button>
              <button type="button" onClick={resetRotation} className="sd-map-control text-[10px] font-extrabold" aria-label="إعادة اتجاه الخريطة">شمال</button>
            </>
          ) : null}
        </div>
      ) : null}
      {children ? <div className="absolute inset-0 z-10 pointer-events-none">{children}</div> : null}
    </div>
  );
}
