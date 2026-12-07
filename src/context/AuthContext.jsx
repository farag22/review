import { getAppVariant } from "../lib/variant";
import React, { createContext, useContext, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { Browser as CapBrowser } from "@capacitor/browser";
import { supabase, AUTH_STORAGE_KEY } from "../lib/supabase";
import { isAdminUser } from "../lib/admin";
import { accountHomePath, clearAuthStorage } from "../lib/session";
import { registerPush } from "../lib/push";

const AuthContext = createContext(null);

const NATIVE_APP_SCHEMES = {
  rider: "com.sahildrive.rider",
  captain: "com.sahildrive.captain",
  admin: "com.sahildrive.admin",
};

function isNativeApp() {
  try {
    return Capacitor.isNativePlatform();
  } catch (_err) {
    return false;
  }
}

function nativeAuthRedirectUrl() {
  const variant = getAppVariant();
  const scheme = NATIVE_APP_SCHEMES[variant] || "com.sahildrive.app";
  return `${scheme}://auth/callback`;
}

const PENDING_KEY = "sd-pending-handoff";
const HANDOFF_MAX_MS = 5 * 60 * 1000;

function withTimeout(promise, ms, label) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(label)), ms))]);
}

async function claimHandoff(nonce) {
  const sbUrl = import.meta.env.VITE_SUPABASE_URL;
  const sbKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const res = await withTimeout(
    fetch(`${sbUrl}/rest/v1/rpc/auth_handoff_claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: sbKey, Authorization: `Bearer ${sbKey}` },
      body: JSON.stringify({ p_nonce: nonce }),
    }),
    10000,
    "claim-timeout"
  );
  if (!res.ok) throw new Error(`claim-${res.status}`);
  const rows = await res.json();
  return Array.isArray(rows) && rows[0]?.access_token ? rows[0] : null;
}

async function applyHandoffTokens(row) {
  try {
    const { error: setErr } = await withTimeout(
      supabase.auth.setSession({ access_token: row.access_token, refresh_token: row.refresh_token }),
      10000,
      "set-timeout"
    );
    if (setErr) return { message: authErrorMessage(setErr) };
  } catch (_) {
    try {
      const payload = JSON.parse(atob(row.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      window.localStorage.setItem(
        AUTH_STORAGE_KEY,
        JSON.stringify({ access_token: row.access_token, refresh_token: row.refresh_token, token_type: "bearer", expires_at: payload.exp, expires_in: Math.max(60, payload.exp - Math.floor(Date.now() / 1000)) })
      );
      window.location.reload();
    } catch (err) {
      return { message: `تعذر إكمال تسجيل الدخول (${err?.message || "session"})` };
    }
  }
  return null;
}

// يسأل السيرفر كل 2 ثانية عن الجلسة اللي المتصفح سلّمها بالكود السري. ينتهي بنتيجة أو بخطأ واضح.
async function pollHandoff(nonce, startedAt, isCancelled = () => false) {
  let fails = 0;
  let lastErr = "";
  while (!isCancelled()) {
    if (Date.now() - startedAt > HANDOFF_MAX_MS) {
      return { message: `لم يكتمل تسجيل الدخول باستخدام Google. جرّب تاني${lastErr ? ` (${lastErr})` : ""}` };
    }
    try {
      const row = await claimHandoff(nonce);
      fails = 0;
      if (row) {
        const err = await applyHandoffTokens(row);
        try { window.localStorage.removeItem(PENDING_KEY); } catch (_) { /* ignore */ }
        return err;
      }
    } catch (e) {
      fails += 1;
      lastErr = e?.message || "network";
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return { message: "cancelled" };
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [driver, setDriver] = useState(null);
  const [accountType, setAccountType] = useState("guest");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (session?.user?.id) registerPush(session.user.id);
  }, [session?.user?.id]);

  useEffect(() => {
    // التطبيق اتفتح تاني أثناء تسجيل جوجل: نكمل نستلم الجلسة
    let cancelled = false;
    try {
      const pending = JSON.parse(window.localStorage.getItem(PENDING_KEY) || "null");
      if (pending?.nonce && Date.now() - pending.startedAt < HANDOFF_MAX_MS) {
        pollHandoff(pending.nonce, pending.startedAt, () => cancelled).then((err) => {
          if (err && err.message !== "cancelled") window.localStorage.removeItem(PENDING_KEY);
        });
      } else if (pending) {
        window.localStorage.removeItem(PENDING_KEY);
      }
    } catch (_) { /* ignore */ }
    return () => { cancelled = true; };
  }, []);

  async function hydrateAccount(nextSession) {
    const user = nextSession?.user || null;
    if (!user?.id) {
      setProfile(null);
      setDriver(null);
      setAccountType("guest");
      return "guest";
    }

    let profileRow = null;
    let driverRow = null;
    let profileError = null;
    let driverError = null;
    try {
      const [{ data: nextProfileRow, error: nextProfileError }, { data: nextDriverRow, error: nextDriverError }] =
        await Promise.all([
          supabase.from("profiles").select("id, full_name, phone, role, avatar_url").eq("id", user.id).maybeSingle(),
          supabase.from("drivers").select("id, user_id, full_name, phone, car_model, plate_number, ride_type").eq("user_id", user.id).maybeSingle(),
        ]);
      profileRow = nextProfileRow;
      driverRow = nextDriverRow;
      profileError = nextProfileError;
      driverError = nextDriverError;
    } catch {
      profileRow = null;
      driverRow = null;
    }

    const authGone = [profileError?.message, driverError?.message].some((msg) =>
      /jwt|session|not authenticated|invalid/i.test(String(msg || ""))
    );
    if (authGone) {
      await signOut();
      return "guest";
    }

    const nextProfile = profileRow || {
      id: user.id,
      full_name: user.user_metadata?.full_name || "",
      phone: user.user_metadata?.phone || "",
      role: "rider",
    };
    if (!profileRow && !driverRow) {
      await supabase.from("profiles").upsert({
        id: user.id,
        full_name: user.user_metadata?.full_name || user.user_metadata?.name || "",
        phone: user.user_metadata?.phone || null,
        avatar_url: user.user_metadata?.avatar_url || user.user_metadata?.picture || null,
      });
    }
    setProfile(nextProfile);
    setDriver(driverRow || null);

    let type = "rider";
    if (isAdminUser(user, nextProfile?.role)) type = "admin";
    else if (driverRow || nextProfile?.role === "captain") type = "captain";
    setAccountType(type);
    return type;
  }

  useEffect(() => {
    let cancelled = false;
    let bootstrapped = false;
    let lastToken = null;

    async function applySession(nextSession, { finishLoading } = {}) {
      if (cancelled) return;
      const token = nextSession?.access_token || null;
      const sameUser = token === lastToken && Boolean(token) === Boolean(nextSession?.user);
      lastToken = token;
      setSession(nextSession || null);
      if (!sameUser) {
        try {
          await hydrateAccount(nextSession);
        } catch {
          if (!nextSession?.user) {
            setProfile(null);
            setDriver(null);
            setAccountType("guest");
          }
        }
      }
      if (finishLoading && !cancelled) setLoading(false);
    }

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        bootstrapped = true;
        await applySession(data?.session || null, { finishLoading: true });
      })
      .catch(async () => {
        bootstrapped = true;
        await applySession(null, { finishLoading: true });
      });

    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === "INITIAL_SESSION") return;
      setTimeout(() => {
        applySession(newSession, { finishLoading: bootstrapped });
      }, 0);
    });

    function restoreIfVisible() {
      if (document.visibilityState !== "visible") return;
      supabase.auth.getSession().then(({ data }) => {
        if (cancelled) return;
        applySession(data?.session || null, { finishLoading: true });
      });
    }
    window.addEventListener("focus", restoreIfVisible);
    document.addEventListener("visibilitychange", restoreIfVisible);

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
      window.removeEventListener("focus", restoreIfVisible);
      document.removeEventListener("visibilitychange", restoreIfVisible);
    };
  }, []);

  async function signInWithEmail(email, password) {
    const identity = resolveLoginIdentity(email);
    if (!identity.email) {
      return { data: { user: null, session: null }, error: { message: "أدخل بريدًا إلكترونيًا أو رقم هاتف صحيح" } };
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: identity.email,
      password,
    });
    return { data, error: error ? { ...error, message: authErrorMessage(error) } : null };
  }

  async function signInWithGoogle(redirectPath = "/signin") {
    if (isNativeApp()) {
      return signInWithGoogleNative();
    }
    const redirectTo = `${window.location.origin}${redirectPath}`;
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    return { data, error: error ? { ...error, message: authErrorMessage(error) } : null };
  }

  // APK: Google blocks OAuth inside a WebView, so sign-in happens in the phone's browser (/auth-bridge page).
  // That page parks the session under a secret one-time code; the app polls and claims it.
  // No deep link back into the app is needed. The pending code is saved, so a restarted app resumes it.
  async function signInWithGoogleNative() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const url = `https://review-sandy-tau.vercel.app/auth-bridge?nonce=${nonce}`;
    const startedAt = Date.now();
    try { window.localStorage.setItem(PENDING_KEY, JSON.stringify({ nonce, startedAt })); } catch (_) { /* ignore */ }
    CapBrowser.open({ url }).catch(() => {
      try { window.location.href = url; } catch (_) { /* ignore */ }
    });
    await new Promise((r) => setTimeout(r, 3000));
    const err = await pollHandoff(nonce, startedAt);
    try { await CapBrowser.close(); } catch (_) { /* ignore */ }
    if (err) {
      try { window.localStorage.removeItem(PENDING_KEY); } catch (_) { /* ignore */ }
    }
    return { data: null, error: err };
  }

  async function signUpWithEmail({ fullName, email, phone, password }) {
    const identity = resolveEmailAndPhone(email, phone);
    if (!identity.email) {
      return { data: { user: null, session: null }, error: { message: "أدخل بريدًا إلكترونيًا صحيحًا أو رقم هاتف" } };
    }
    const { data, error } = await supabase.auth.signUp({
      email: identity.email,
      password,
      options: { data: { full_name: fullName, phone: identity.phone } },
    });
    if (!error && data.user) {
      await supabase.from("profiles").upsert({
        id: data.user.id,
        full_name: fullName,
        phone: identity.phone,
      });
    }
    return { data, error: error ? { ...error, message: authErrorMessage(error) } : null };
  }

  async function signUpCaptain({
    fullName,
    email,
    phone,
    password,
    carModel,
    plateNumber,
    rideType,
  }) {
    const identity = resolveEmailAndPhone(email, phone);
    if (!identity.email) {
      return { data: { user: null, session: null }, error: { message: "أدخل بريدًا إلكترونيًا صحيحًا في خانة الإيميل" } };
    }
    const meta = {
      role: "captain",
      full_name: fullName,
      phone: identity.phone,
      car_model: carModel || null,
      plate_number: plateNumber || null,
      ride_type: rideType || null,
    };
    const { data, error } = await supabase.auth.signUp({
      email: identity.email,
      password,
      options: { data: meta },
    });
    if (!error && data.user) {
      await supabase.from("profiles").upsert({
        id: data.user.id,
        full_name: fullName,
        phone: identity.phone,
      });
      await supabase.from("drivers").upsert(
        {
          user_id: data.user.id,
          full_name: fullName,
          phone: identity.phone,
          car_model: carModel || null,
          plate_number: plateNumber || null,
          ride_type: rideType || null,
          is_online: false,
        },
        { onConflict: "user_id" }
      );
    }
    return { data, error: error ? { ...error, message: authErrorMessage(error) } : null };
  }

  async function sendResetCode(email) {
    const identity = resolveLoginIdentity(email);
    if (!identity.email) {
      return { data: null, error: { message: "أدخل بريدًا إلكترونيًا أو رقم هاتف صحيح" } };
    }
    const { data, error } = await supabase.auth.resetPasswordForEmail(identity.email, {
      redirectTo: `${window.location.origin}/create-new-password`,
    });
    return { data, error: error ? { ...error, message: authErrorMessage(error) } : null };
  }

  async function verifyResetCode(email, code) {
    const identity = resolveLoginIdentity(email);
    if (!identity.email) {
      return { data: null, error: { message: "أدخل بريدًا إلكترونيًا أو رقم هاتف صحيح" } };
    }
    const { data, error } = await supabase.auth.verifyOtp({
      email: identity.email,
      token: code,
      type: "recovery",
    });
    return { data, error: error ? { ...error, message: authErrorMessage(error) } : null };
  }

  async function updatePassword(newPassword) {
    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    return { data, error: error ? { ...error, message: authErrorMessage(error) } : null };
  }

  async function signOut() {
    try {
      await supabase.auth.signOut();
    } catch {
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        /* ignore */
      }
    }
    clearAuthStorage();
    setSession(null);
    setProfile(null);
    setDriver(null);
    setAccountType("guest");
  }

  async function updateProfile({ fullName, phone }) {
    const user = session?.user;
    if (!user?.id) throw new Error("سجّل الدخول أولاً");
    const nextPhone = normalizePhone(phone) || String(phone || "").trim() || null;
    const { data, error } = await supabase
      .from("profiles")
      .upsert({
        id: user.id,
        full_name: fullName,
        phone: nextPhone,
      })
      .select("id, full_name, phone, role, avatar_url")
      .single();
    if (error) throw error;
    await supabase.auth.updateUser({
      data: { full_name: fullName, phone: nextPhone },
    });
    if (driver?.id) {
      await supabase
        .from("drivers")
        .update({ full_name: fullName, phone: nextPhone })
        .eq("id", driver.id);
      setDriver((prev) => (prev ? { ...prev, full_name: fullName, phone: nextPhone } : prev));
    }
    setProfile(data);
    return data;
  }

  async function refreshAccount(nextSession = session) {
    if (nextSession) setSession(nextSession);
    return hydrateAccount(nextSession);
  }

  const value = {
    session,
    user: session?.user ?? null,
    profile,
    driver,
    accountType,
    homePath: accountHomePath(accountType),
    loading,
    signInWithEmail,
    signInWithGoogle,
    signUpWithEmail,
    signUpCaptain,
    sendResetCode,
    verifyResetCode,
    updatePassword,
    updateProfile,
    refreshAccount,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function looksLikeEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

function phoneAuthEmail(phone) {
  const digits = normalizePhone(phone);
  if (!digits) return "";
  return `${digits}@phone.sahil-drive.app`;
}

function resolveLoginIdentity(value) {
  const raw = String(value || "").trim();
  if (looksLikeEmail(raw)) return { email: normalizeEmail(raw), phone: null };
  const phone = normalizePhone(raw);
  if (phone) return { email: phoneAuthEmail(phone), phone };
  return { email: "", phone: null };
}

function authErrorMessage(error) {
  const text = String(error?.message || "").toLowerCase();
  if (text.includes("invalid login")) return "البريد الإلكتروني أو كلمة السر غير صحيحة";
  if (text.includes("email not confirmed")) return "أكد بريدك الإلكتروني ثم سجّل الدخول";
  if (text.includes("already registered") || text.includes("user already")) return "هذا الحساب مسجّل بالفعل، سجّل الدخول";
  if (text.includes("password")) return "كلمة السر غير صالحة";
  if (text.includes("rate limit") || text.includes("too many")) return "محاولات كثيرة، انتظر قليلاً ثم أعد المحاولة";
  return error?.message || "تعذر إتمام العملية، حاول مرة أخرى";
}

export function resolveEmailAndPhone(email, phone) {
  const rawEmail = String(email || "").trim();
  const rawPhone = String(phone || "").trim();
  if (looksLikeEmail(rawPhone) && (normalizePhone(rawEmail) || !looksLikeEmail(rawEmail))) {
    return {
      email: normalizeEmail(rawPhone),
      phone: normalizePhone(rawEmail),
    };
  }
  if (looksLikeEmail(rawEmail)) {
    return {
      email: normalizeEmail(rawEmail),
      phone: looksLikeEmail(rawPhone) ? null : normalizePhone(rawPhone),
    };
  }
  if (looksLikeEmail(rawPhone)) {
    return { email: normalizeEmail(rawPhone), phone: null };
  }
  const phoneDigits = normalizePhone(rawPhone || rawEmail);
  if (phoneDigits) return { email: phoneAuthEmail(phoneDigits), phone: phoneDigits };
  return { email: "", phone: phoneDigits };
}
