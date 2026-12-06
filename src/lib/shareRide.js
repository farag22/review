// مشاركة ملخص الرحلة (مثل "شارك رحلتك" في أوبر) — بدون أي خادم:
// Web Share API إن توفرت، وإلا رسالة واتساب جاهزة.
export function shareRideSummary({
  driverName,
  car,
  plate,
  pickupLabel,
  destinationLabel,
  etaMin,
  rideLabel,
}) {
  const lines = [
    "رحلتي على Sahil Drive",
    pickupLabel ? `من: ${pickupLabel}` : null,
    destinationLabel ? `إلى: ${destinationLabel}` : null,
    rideLabel ? `نوع الرحلة: ${rideLabel}` : null,
    driverName
      ? `الكابتن: ${driverName}${car ? ` · ${car}` : ""}${plate ? ` · ${plate}` : ""}`
      : null,
    etaMin ? `الوصول المتوقع خلال ${etaMin} دقيقة تقريبًا` : null,
  ]
    .filter(Boolean)
    .join("\n");

  if (typeof navigator !== "undefined" && navigator.share) {
    return navigator.share({ title: "Sahil Drive", text: lines }).catch(() => {});
  }
  if (typeof window !== "undefined") {
    window.open(`https://wa.me/?text=${encodeURIComponent(lines)}`, "_blank", "noopener");
  }
  return Promise.resolve();
}
