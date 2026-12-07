import React, { useEffect, useState } from "react";
import { supabase, AUTH_STORAGE_KEY } from "../../lib/supabase";

const KEY = "sd-handoff-nonce";

// صفحة بتتفتح في متصفح الموبايل: بتسجل بجوجل وتسلّم الجلسة للتطبيق بكود سري لمرة واحدة.
export default function AuthBridge() {
  const [status, setStatus] = useState("working");

  useEffect(() => {
    let cancelled = false;
    async function run() {
      const params = new URLSearchParams(window.location.search);
      const incoming = params.get("nonce");
      if (incoming) {
        window.localStorage.setItem(KEY, incoming);
        try { window.localStorage.removeItem(AUTH_STORAGE_KEY); } catch (_) { /* ignore */ }
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: `${window.location.origin}/auth-bridge` },
        });
        if (error && !cancelled) setStatus("error");
        return;
      }
      const nonce = window.localStorage.getItem(KEY);
      if (!nonce) { setStatus("error"); return; }
      let session = null;
      for (let i = 0; i < 40 && !session && !cancelled; i += 1) {
        const { data } = await supabase.auth.getSession();
        session = data?.session || null;
        if (!session) await new Promise((r) => setTimeout(r, 500));
      }
      if (!session) { if (!cancelled) setStatus("error"); return; }
      const { error } = await supabase.rpc("auth_handoff_put", {
        p_nonce: nonce,
        p_access: session.access_token,
        p_refresh: session.refresh_token,
      });
      window.localStorage.removeItem(KEY);
      // نمسح الجلسة من المتصفح عشان نفس الـ refresh token ما يتشاركش بين اتنين
      // ما نعملش signOut: ده بيلغي الجلسة على السيرفر وهي دلوقتي بتاعة التطبيق. بنوقف التجديد ونمسح التخزين بس.
      try { await supabase.auth.stopAutoRefresh(); } catch (_) { /* ignore */ }
      try { window.localStorage.removeItem(AUTH_STORAGE_KEY); } catch (_) { /* ignore */ }
      if (!cancelled) setStatus(error ? "error" : "done");
    }
    run();
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-8 text-center gap-3" dir="rtl">
      {status === "working" && <p className="text-[16px] font-bold">جاري تسجيل الدخول...</p>}
      {status === "done" && (
        <>
          <p className="text-[20px] font-extrabold text-emerald-700">تم تسجيل الدخول ✓</p>
          <p className="text-[15px] text-ink/70">ارجع لتطبيق Sahil Drive وهيفتح لوحده.</p>
        </>
      )}
      {status === "error" && (
        <>
          <p className="text-[18px] font-extrabold text-red-600">تعذر تسجيل الدخول</p>
          <p className="text-[15px] text-ink/70">ارجع للتطبيق واضغط جوجل تاني.</p>
        </>
      )}
    </div>
  );
}
