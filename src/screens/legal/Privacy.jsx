import React from "react";
import { Link, useNavigate } from "react-router-dom";

export default function Privacy() {
  const navigate = useNavigate();
  return (
    <div className="flex-1 flex flex-col px-6 pt-8 pb-10" dir="rtl">
      <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))} className="self-start text-[13px] font-bold text-brand-600 mb-4">
        رجوع
      </button>
      <h1 className="text-2xl font-extrabold">سياسة الخصوصية</h1>
      <p className="text-[12px] text-ink/45 mt-1">آخر تحديث: ديسمبر 2026</p>
      <div className="mt-6 space-y-5">
        <section>
          <h2 className="text-[16px] font-extrabold">١. البيانات اللي بنجمعها</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">الاسم، رقم الهاتف، البريد الإلكتروني، الموقع الجغرافي أثناء استخدام التطبيق (لتحديد نقطة الاستلام وتتبع الرحلة)، تفاصيل الرحلات والرسائل بين الراكب والكابتن، وبيانات المركبة للكباتن.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٢. ليه بنستخدمها</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">لتشغيل الخدمة: مطابقة الراكب بكابتن قريب، تتبع الرحلة، حساب السعر، المحفظة، والدعم الفني.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٣. المشاركة</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">الكابتن بيشوف اسم الراكب ونقطة الاستلام والوجهة أثناء الرحلة فقط، والراكب بيشوف اسم الكابتن ومركبته وموقعه. مش بنبيع بياناتك لأي جهة.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٤. التخزين والحماية</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">البيانات محفوظة على خدمة Supabase بصلاحيات وصول تمنع أي مستخدم من قراءة بيانات غيره، باستثناء ما يلزم لتنفيذ الرحلة والإدارة.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٥. الموقع</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">التطبيق بيطلب إذن الموقع وتقدر تسحبه من إعدادات الجهاز، لكن ساعتها مش هتقدر تطلب أو تستقبل رحلات.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٦. حقوقك</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">تقدر تطلب تعديل بياناتك أو حذف حسابك بالتواصل معنا على 01115413154.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٧. التعديلات</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">ممكن نحدّث السياسة دي، وهنكتب تاريخ آخر تحديث أعلى الصفحة.</p>
        </section>
      </div>
      <p className="mt-8 text-[13px] text-ink/60">
        <Link to="/terms" className="underline">شروط الاستخدام</Link> · <Link to="/privacy" className="underline">سياسة الخصوصية</Link>
      </p>
    </div>
  );
}
