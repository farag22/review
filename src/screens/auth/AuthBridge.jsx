import React, { useEffect, useState } from "react";
import { supabase, AUTH_STORAGE_KEY } from "../../lib/supabase";

const KEY = "sd-handoff-nonce";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// صفحة بتتفتح في متصفح الموبايل: بتسجل بجوجل وتسلّم الجلسة للتطبيق بكود سري لمرة واحدة.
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
      const params = new URLSearchParams(window.location.search);
      const incoming = params.get("nonce");
      if (incoming) {
        window.localStorage.setItem(KEY, incoming);
        try { window.localStorage.removeItem(AUTH_STORAGE_KEY); } catch (_) { /* ignore */ }
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: `${window.location.origin}/auth-bridge` },
        });
        if (error) fail(`start: ${error.message}`);
        return;
      }
      const nonce = window.localStorage.getItem(KEY);
      const oauthErr = params.get("error_description") || params.get("error");
      if (oauthErr) { fail(`google: ${oauthErr}`); return; }
      if (!nonce) { fail("no-nonce (الكود السري مش موجود في المتصفح)"); return; }
      // المكتبة بتبدّل الكود لوحدها. لو ما جهزتش خلال 6 ثواني نبدله بإيدينا.
      let session = null;
      let lastErr = "";
      for (let i = 0; i < 12 && !session && !cancelled; i += 1) {
        const { data, error } = await supabase.auth.getSession();
        if (error) lastErr = error.message;
        session = data?.session || null;
        if (!session) await sleep(500);
      }
      const code = new URLSearchParams(window.location.search).get("code");
      if (!session && code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) lastErr = `exchange: ${error.message}`;
        session = data?.session || null;
      }
      if (!session) { fail(`no-session ${code ? "(code موجود)" : "(مفيش code في الرابط)"} ${lastErr}`); return; }
      const { error } = await supabase.rpc("auth_handoff_put", {
        p_nonce: nonce,
        p_access: session.access_token,
        p_refresh: session.refresh_token,
      });
      if (error) { fail(`store: ${error.message}`); return; }
      window.localStorage.removeItem(KEY);
      // ما نعملش signOut: ده بيلغي الجلسة على السيرفر وهي دلوقتي بتاعة التطبيق. بنوقف التجديد ونمسح التخزين بس.
      try { await supabase.auth.stopAutoRefresh(); } catch (_) { /* ignore */ }
      try { window.localStorage.removeItem(AUTH_STORAGE_KEY); } catch (_) { /* ignore */ }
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
