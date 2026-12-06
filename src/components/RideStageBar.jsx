import React from "react";

// شريط مراحل الرحلة مثل أوبر/كريم: الطلب → الكابتن في الطريق → وصل → الرحلة جارية
const STAGES = [
  { id: "requested", label: "الطلب" },
  { id: "accepted", label: "في الطريق" },
  { id: "arrived", label: "وصل" },
  { id: "in_progress", label: "الرحلة" },
];

function stageIndex(status) {
  if (status === "in_progress" || status === "started") return 3;
  if (status === "arrived") return 2;
  if (status === "accepted") return 1;
  return 0;
}

export default function RideStageBar({ status }) {
  const current = stageIndex(status);
  return (
    <div className="flex items-center" dir="rtl" aria-label="مرحلة الرحلة">
      {STAGES.map((stage, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <React.Fragment key={stage.id}>
            {i > 0 ? (
              <span
                className={`h-0.5 flex-1 rounded-full transition-colors ${
                  i <= current ? "bg-brand-600" : "bg-black/10"
                }`}
              />
            ) : null}
            <span className="flex flex-col items-center gap-1 shrink-0 px-1">
              <span
                className={`w-2.5 h-2.5 rounded-full transition-all ${
                  done
                    ? "bg-brand-600"
                    : active
                      ? "bg-brand-600 ring-4 ring-brand-600/20"
                      : "bg-black/15"
                }`}
              />
              <span
                className={`text-[10px] font-bold ${
                  active ? "text-brand-700" : done ? "text-ink/60" : "text-ink/35"
                }`}
              >
                {stage.label}
              </span>
            </span>
          </React.Fragment>
        );
      })}
    </div>
  );
}
