import React, { useEffect, useState } from "react";

const SB_URL = import.meta.env.VITE_SUPABASE_URL;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

// صفحة بتتفتح في متصفح الموبايل: بتسجل بجوجل وتسلّم الجلسة للتطبيق بكود سري لمرة واحدة.
// مفيش اعتماد على تخزين المتصفح: الكود السري ماشي في مسار الرابط، والجلسة راجعة في الـ hash (implicit flow).
export default function AuthBridge() {
  const [status, setStatus] = useState("working");
  const [reason, setReason] = useState("");

  useEffect(() => {
    let cancelled = false;
    const fail = (why) => {
      if (cancelled) return;
      setReason(why);
      setStatus("error");
    };
    async function run() {
      const loc = window.location;
      const fromPath = loc.pathname.replace(/^\/auth-bridge\/?/, "").split("/")[0];
      const nonce = fromPath || new URLSearchParams(loc.search).get("nonce") || "";
      const hash = new URLSearchParams(loc.hash.replace(/^#/, ""));
      const query = new URLSearchParams(loc.search);
      const err = hash.get("error_description") || hash.get("error") || query.get("error_description") || query.get("error");
      if (err) { fail(`google: ${err}`); return; }
      if (nonce.length < 32) { fail("no-nonce (الكود السري مش في الرابط)"); return; }
      const access = hash.get("access_token");
      const refresh = hash.get("refresh_token");
      if (!access) {
        if (query.get("code")) { fail("got-code-not-tokens (الرجوع جه بـ code بدل الجلسة)"); return; }
        // المرحلة الأولى: نروح لجوجل. من غير code_challenge يبقى implicit.
        const redirectTo = `${loc.origin}/auth-bridge/${nonce}`;
        loc.replace(`${SB_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`);
        return;
      }
      // المرحلة الثانية: خزّن الجلسة تحت الكود السري
      const res = await fetch(`${SB_URL}/rest/v1/rpc/auth_handoff_put`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: `Bearer ${access}` },
        body: JSON.stringify({ p_nonce: nonce, p_access: access, p_refresh: refresh || "" }),
      });
      if (!res.ok) {
        let msg = "";
        try { msg = (await res.json()).message || ""; } catch (_) { /* ignore */ }
        fail(`store: ${res.status} ${msg}`);
        return;
      }
      window.history.replaceState(null, "", `/auth-bridge/done`);
      if (!cancelled) setStatus("done");
    }
    run().catch((e) => fail(`error: ${e?.message || e}`));
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-8 text-center gap-3" dir="rtl" style={{ fontFamily: "Cairo, sans-serif" }}>
      {status === "working" && <p className="text-[16px] font-bold">جاري تسجيل الدخول...</p>}
      {status === "done" && (
        <>
          <p className="text-[20px] font-extrabold text-emerald-700">تم تسجيل الدخول ✓</p>
          <p className="text-[15px] opacity-70">ارجع لتطبيق Sahil Drive وهيفتح لوحده.</p>
        </>
      )}
      {status === "error" && (
        <>
          <p className="text-[18px] font-extrabold text-red-600">تعذر تسجيل الدخول</p>
          <p className="text-[15px] opacity-70">ارجع للتطبيق واضغط جوجل تاني.</p>
          <p dir="ltr" className="text-[12px] opacity-60 break-words max-w-full">السبب: {reason}</p>
        </>
      )}
    </div>
  );
}
