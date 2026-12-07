import { getAppVariant } from "../lib/variant";
import React, { createContext, useContext, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { Browser as CapBrowser } from "@capacitor/browser";
import { supabase } from "../lib/supabase";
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

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [driver, setDriver] = useState(null);
  const [accountType, setAccountType] = useState("guest");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (session?.user?.id) registerPush(session.user.id);
  }, [session?.user?.id]);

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

  // In the APK (Android WebView) Google blocks OAuth with disallowed_useragent,
  // so open the flow in a Chrome Custom Tab and catch the custom-scheme deep link back.
  async function signInWithGoogleNative() {
    const redirectTo = nativeAuthRedirectUrl();
    const scheme = redirectTo.split("://")[0];
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error) return { data: null, error: { ...error, message: authErrorMessage(error) } };
    if (!data?.url) return { data: null, error: { message: "تعذر بدء تسجيل الدخول باستخدام Google" } };
    return new Promise((resolve) => {
      let settled = false;
      let urlListener;
      let finishedListener;
      const cleanup = async () => {
        try { await urlListener?.remove(); } catch (_) { /* ignore */ }
        try { await finishedListener?.remove(); } catch (_) { /* ignore */ }
      };
      const finish = async (result) => {
        if (settled) return;
        settled = true;
        await cleanup();
        try { await CapBrowser.close(); } catch (_) { /* ignore */ }
        resolve(result);
      };
      CapApp.addListener("appUrlOpen", async ({ url }) => {
        if (!url || !url.startsWith(`${scheme}://`)) return;
        let result = { data: null, error: null };
        try {
          const parsed = new URL(url);
          const code = parsed.searchParams.get("code");
          const oauthError = parsed.searchParams.get("error_description") || parsed.searchParams.get("error");
          if (code) {
            const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
            if (exchangeError) {
              result = { data: null, error: { ...exchangeError, message: authErrorMessage(exchangeError) } };
            }
          } else if (oauthError) {
            result = { data: null, error: { message: oauthError } };
          } else {
            result = { data: null, error: { message: "تعذر إكمال تسجيل الدخول باستخدام Google" } };
          }
        } catch (_err) {
          result = { data: null, error: { message: "تعذر إكمال تسجيل الدخول باستخدام Google" } };
        }
        await finish(result);
      }).then((listener) => { urlListener = listener; });
      CapBrowser.addListener("browserFinished", () => {
        finish({ data: null, error: { message: "لم يكتمل تسجيل الدخول باستخدام Google" } });
      }).then((listener) => { finishedListener = listener; });
      // لو الـ Custom Tab ما فتحش، نفتح الرابط في متصفح الموبايل نفسه (الـ APK بيحول أي رابط خارجي للمتصفح)
      // والرجوع بيتم بنفس الرابط العميق.
      const openExternally = () => {
        try {
          window.location.href = data.url;
          setTimeout(() => {
            finish({ data: null, error: { message: "لم يكتمل تسجيل الدخول باستخدام Google" } });
          }, 5 * 60 * 1000);
        } catch (_) {
          finish({ data: null, error: { message: "تعذر فتح صفحة تسجيل الدخول" } });
        }
      };
      CapBrowser.open({ url: data.url }).catch(openExternally);
    });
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
