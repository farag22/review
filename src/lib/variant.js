// Which app is this: "rider" | "captain" | "admin" | "" (plain website).
// APKs load the live site with ?app=<variant>; we remember it so later pages keep it.
export function getAppVariant() {
  const built = import.meta.env.VITE_APP_VARIANT || "";
  if (built) return built;
  try {
    const q = new URLSearchParams(window.location.search).get("app");
    if (q === "rider" || q === "captain" || q === "admin") {
      localStorage.setItem("sd_variant", q);
      return q;
    }
    const saved = localStorage.getItem("sd_variant");
    if (saved === "rider" || saved === "captain" || saved === "admin") return saved;
  } catch {
    /* ignore */
  }
  return "";
}
