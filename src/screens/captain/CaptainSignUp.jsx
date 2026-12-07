import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PrimaryButton, TextField } from "../../components/ui";
import { useAuth, resolveEmailAndPhone } from "../../context/AuthContext";
import { rideTypeLabel } from "../../lib/geo";
import { supabase } from "../../lib/supabase";

const FALLBACK_TYPES = [
  { id: "economy", label: "عربية عادية" },
  { id: "comfort", label: "عربية فاخرة" },
  { id: "masseya", label: "عربية مميزة" },
  { id: "tuktuk", label: "توكتوك" },
  { id: "motorcycle", label: "موتوسيكل" },
  { id: "scooter", label: "سكوتر" },
];

export default function CaptainSignUp() {
  const navigate = useNavigate();
  const { signUpCaptain, refreshAccount } = useAuth();
  const [rideTypes, setRideTypes] = useState(FALLBACK_TYPES);
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
    carModel: "",
    plateNumber: "",
    rideType: "economy",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabase.from("ride_types").select("id,label").then(({ data }) => {
      if (!data?.length) return;
      const mapped = data.map((t) => ({ ...t, label: rideTypeLabel(t.id, t.label) }));
      const hasMotorcycle = mapped.some((t) => t.id === "motorcycle");
      setRideTypes(hasMotorcycle ? mapped : [...mapped, { id: "motorcycle", label: "موتوسيكل" }]);
    });
  }, []);

  function update(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (form.password !== form.confirmPassword) {
      setError("كلمة السر غير متطابقة");
      return;
    }
    if (form.password.length < 6) {
      setError("كلمة السر يجب ألا تقل عن 6 أحرف");
      return;
    }
    const identity = resolveEmailAndPhone(form.email, form.phone);
    if (!identity.email) {
      setError("أدخل بريدًا إلكترونيًا صحيحًا في خانة الإيميل");
      return;
    }
    setLoading(true);
    const { data, error: signError } = await signUpCaptain({
      ...form,
      email: identity.email,
      phone: identity.phone,
    });
    setLoading(false);
    if (signError) {
      setError(signError.message || "حدث خطأ، حاول مرة أخرى");
      return;
    }
    if (!data?.session) {
      navigate("/captain", {
        replace: true,
        state: { notice: "تم إنشاء الحساب. سجّل الدخول بالبريد أو رقم الهاتف" },
      });
      return;
    }
    await refreshAccount(data.session);
    navigate("/captain/dashboard", { replace: true });
  }

  return (
    <div className="flex-1 flex flex-col px-6 pt-10">
      <p className="text-[12px] font-bold text-brand-600 mb-2">كابتن</p>
      <h1 className="text-2xl font-extrabold">تسجيل سائق</h1>
      <p className="text-ink/55 text-[14px] mt-1">أنشئ حسابك واربطه بجدول السائقين لبدء استقبال الطلبات</p>

      <form onSubmit={handleSubmit} className="mt-8 space-y-4 flex-1 flex flex-col">
        <TextField
          label="الاسم بالكامل"
          name="fullName"
          autoComplete="name"
          placeholder="اكتب اسمك"
          value={form.fullName}
          onChange={(e) => update("fullName", e.target.value)}
          required
        />
        <TextField
          label="البريد الإلكتروني"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          dir="ltr"
          placeholder="captain@example.com"
          value={form.email}
          onChange={(e) => update("email", e.target.value)}
          required
        />
        <TextField
          label="رقم الهاتف"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          placeholder="01xxxxxxxxx"
          value={form.phone}
          onChange={(e) => update("phone", e.target.value)}
          required
        />
        <TextField
          label="موديل المركبة"
          placeholder="هيونداي إلنترا"
          value={form.carModel}
          onChange={(e) => update("carModel", e.target.value)}
          required
        />
        <TextField
          label="رقم اللوحة"
          placeholder="ق ل ب 1204"
          value={form.plateNumber}
          onChange={(e) => update("plateNumber", e.target.value)}
          required
        />
        <label className="block">
          <span className="block text-[13px] text-ink/60 mb-1.5">نوع المركبة</span>
          <select
            className="w-full h-13 py-3.5 px-4 rounded-xl bg-white border border-black/10 text-[15px] focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            value={form.rideType}
            onChange={(e) => update("rideType", e.target.value)}
          >
            {rideTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <TextField
          label="كلمة السر"
          name="password"
          type="password"
          autoComplete="new-password"
          placeholder="ادخل كلمة السر"
          value={form.password}
          onChange={(e) => update("password", e.target.value)}
          minLength={6}
          required
        />
        <TextField
          label="تأكيد كلمة السر"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          placeholder="أعد كتابة كلمة السر"
          value={form.confirmPassword}
          onChange={(e) => update("confirmPassword", e.target.value)}
          minLength={6}
          required
        />
        {error && <p className="text-red-500 text-[13px]">{error}</p>}

        <div className="flex-1" />

        <p className="text-[11px] text-ink/45 leading-5">
          بالضغط على التسجيل أنت توافق على <Link to="/terms" className="underline text-brand-600">شروط الاستخدام</Link> و<Link to="/privacy" className="underline text-brand-600">سياسة الخصوصية</Link>
        </p>
        <PrimaryButton type="submit" disabled={loading}>
          {loading ? "جاري الإنشاء..." : "إنشاء حساب كابتن"}
        </PrimaryButton>

        <p className="text-center text-[13px] text-ink/55 pb-4">
          لديك حساب كابتن؟{" "}
          <button
            type="button"
            onClick={() => navigate("/captain")}
            className="text-brand-600 font-bold"
          >
            تسجيل الدخول
          </button>
        </p>
      </form>
    </div>
  );
}
