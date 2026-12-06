import React from "react";
import { Link, useNavigate } from "react-router-dom";

export default function Terms() {
  const navigate = useNavigate();
  return (
    <div className="flex-1 flex flex-col px-6 pt-8 pb-10" dir="rtl">
      <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))} className="self-start text-[13px] font-bold text-brand-600 mb-4">
        رجوع
      </button>
      <h1 className="text-2xl font-extrabold">شروط الاستخدام</h1>
      <p className="text-[12px] text-ink/45 mt-1">آخر تحديث: ديسمبر 2026</p>
      <div className="mt-6 space-y-5">
        <section>
          <h2 className="text-[16px] font-extrabold">١. عن الخدمة</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">ساحل درايف تطبيق يربط الركاب بالكباتن (سيارة، توك توك، سكوتر) داخل محافظة القليوبية. التطبيق وسيط تقني، والكابتن هو المسؤول عن تنفيذ الرحلة.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٢. الحساب</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">لازم تسجل ببيانات صحيحة (اسم ورقم هاتف وبريد إلكتروني) وتحافظ على سرية كلمة السر. أنت مسؤول عن أي نشاط يتم من حسابك.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٣. الرحلات والأسعار</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">السعر المعروض قبل تأكيد الرحلة يتحسب حسب المسافة ونوع المركبة وإعدادات التسعير. ممكن يتغير السعر لو غيرت الوجهة أثناء الرحلة. الدفع نقدًا للكابتن أو من رصيد المحفظة.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٤. المحفظة</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">شحن المحفظة بيتم بطلب يراجعه فريق الإدارة قبل إضافة الرصيد. الرصيد يُستخدم داخل التطبيق فقط.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٥. التزامات الراكب</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">احترام الكابتن، والالتزام بمكان الاستلام المحدد، وعدم استخدام الخدمة في أي نشاط مخالف للقانون.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٦. التزامات الكابتن</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">الكابتن لازم يكون عنده رخصة ومركبة سليمة، ويلتزم بالسلامة وبالقوانين المرورية، ويسدد نسبة التطبيق المستحقة عليه. الحساب ممكن يتقفل مؤقتًا عند تراكم مديونية.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٧. الإيقاف</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">نقدر نوقف أو نقفل أي حساب بيسيء استخدام التطبيق أو بيخالف الشروط دي.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٨. حدود المسؤولية</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">نبذل جهدنا إن التطبيق يشتغل بشكل مستمر، لكن ممكن يحصل انقطاع أو تأخير. التطبيق غير مسؤول عن أي ضرر ينتج عن تصرف الراكب أو الكابتن خارج نطاق التطبيق.</p>
        </section>
        <section>
          <h2 className="text-[16px] font-extrabold">٩. التواصل</h2>
          <p className="mt-1 text-[14px] leading-7 text-ink/70">لأي استفسار أو شكوى: 01115413154.</p>
        </section>
      </div>
      <p className="mt-8 text-[13px] text-ink/60">
        <Link to="/terms" className="underline">شروط الاستخدام</Link> · <Link to="/privacy" className="underline">سياسة الخصوصية</Link>
      </p>
    </div>
  );
}
