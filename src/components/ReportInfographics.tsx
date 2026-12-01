import React from 'react';

export interface KpiCardItem {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}

export interface ChartSeriesItem {
  label: string;
  value: number;
  secondary?: number;
  color?: string;
  subLabel?: string;
}

const DEFAULT_PALETTE = [
  '#f59e0b',
  '#0d9488',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#10b981',
  '#f97316',
  '#6366f1',
  '#06b6d4',
  '#84cc16'
];

export const ReportKpiStrip: React.FC<{
  items: KpiCardItem[];
  resolvedAccent?: string;
}> = ({ items, resolvedAccent = '#d97706' }) => {
  if (!items || items.length === 0) return null;
  const colClass =
    items.length <= 2
      ? 'sm:grid-cols-2'
      : items.length === 3
        ? 'sm:grid-cols-3'
        : 'sm:grid-cols-2 lg:grid-cols-4';

  return (
    <div className={`grid grid-cols-1 ${colClass} gap-3.5 print:hidden`}>
      {items.map((item, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-4 flex flex-col justify-between gap-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{item.label}</span>
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: item.accent || (idx === 0 ? resolvedAccent : DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]) }}
            />
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums leading-tight">
            {item.value}
          </div>
          {item.sub && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={item.sub}>
              {item.sub}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export const InfographicDonutCard: React.FC<{
  title: string;
  subtitle?: string;
  items: ChartSeriesItem[];
  centerLabel?: string;
  centerValue?: string;
  onItemClick?: (item: ChartSeriesItem) => void;
}> = ({ title, subtitle, items, centerLabel = 'ทั้งหมด', centerValue, onItemClick }) => {
  const nonZero = items.filter(i => i.value > 0);
  const total = items.reduce((s, i) => s + Math.max(0, i.value), 0);
  const radius = 56;
  const strokeWidth = 18;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 flex flex-col justify-between gap-4 print:hidden">
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
        {subtitle && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
      </div>

      {total === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">ยังไม่มีข้อมูลสำหรับแสดงกราฟสัดส่วน</div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-5">
          <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 150 150" className="w-full h-full -rotate-90">
              <circle
                cx="75"
                cy="75"
                r={radius}
                fill="none"
                className="stroke-slate-100 dark:stroke-slate-800"
                strokeWidth={strokeWidth}
              />
              {nonZero.map((item, idx) => {
                const ratio = item.value / total;
                const segLength = ratio * circumference;
                const dashArray = `${segLength} ${circumference}`;
                const dashOffset = -cumulativeOffset;
                cumulativeOffset += segLength;
                const color = item.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
                return (
                  <circle
                    key={item.label}
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="none"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeDasharray={dashArray}
                    strokeDashoffset={dashOffset}
                    className={onItemClick ? 'cursor-pointer hover:opacity-85 transition-opacity' : ''}
                    onClick={() => onItemClick?.(item)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 leading-tight">{centerLabel}</span>
              <span className="text-base font-extrabold text-slate-900 dark:text-slate-100 tabular-nums leading-tight mt-0.5">
                {centerValue || total.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="flex-1 w-full space-y-2 max-h-44 overflow-y-auto pr-1">
            {items.slice(0, 8).map((item, idx) => {
              const pct = total > 0 ? ((item.value / total) * 100).toFixed(1) : '0.0';
              const color = item.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
              return (
                <div
                  key={item.label}
                  onClick={() => onItemClick?.(item)}
                  className={`flex items-center justify-between gap-2 text-xs rounded-lg px-2 py-1 ${
                    onItemClick ? 'hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer transition' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="text-slate-700 dark:text-slate-200 font-medium truncate" title={item.label}>
                      {item.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{item.value.toLocaleString()}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 w-11 text-right">({pct}%)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const InfographicHorizontalBarCard: React.FC<{
  title: string;
  subtitle?: string;
  items: ChartSeriesItem[];
  unitLabel?: string;
  resolvedAccent?: string;
  maxItems?: number;
  onItemClick?: (item: ChartSeriesItem) => void;
}> = ({
  title,
  subtitle,
  items,
  unitLabel = 'รายการ',
  resolvedAccent = '#d97706',
  maxItems = 8,
  onItemClick
}) => {
  const sliced = items.slice(0, maxItems);
  const total = items.reduce((s, i) => s + Math.max(0, i.value), 0);
  const maxVal = Math.max(1, ...sliced.map(i => i.value));

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
          {subtitle && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        {onItemClick && sliced.length > 0 && (
          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-2.5 py-0.5 rounded-lg">
            คลิกแท่งกราฟเพื่อดูรายการในกลุ่ม
          </span>
        )}
      </div>

      {sliced.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">ยังไม่มีข้อมูลสำหรับแสดงแผนภูมิแท่ง</div>
      ) : (
        <div className="space-y-2.5">
          {sliced.map((item, idx) => {
            const widthPct = item.value > 0 ? Math.max(4, Math.round((item.value / maxVal) * 100)) : 0;
            const sharePct = total > 0 ? ((item.value / total) * 100).toFixed(1) : '0.0';
            const barColor = item.color || (idx === 0 ? resolvedAccent : DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]);
            return (
              <div
                key={`${item.label}_${idx}`}
                onClick={() => onItemClick?.(item)}
                className={`space-y-1 rounded-xl p-1.5 -mx-1.5 ${
                  onItemClick ? 'hover:bg-amber-50/50 dark:hover:bg-amber-950/40 cursor-pointer transition' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[10px] inline-flex items-center justify-center shrink-0 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={item.label}>
                      {item.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    <span className="font-extrabold text-slate-900 dark:text-slate-100">
                      {item.value.toLocaleString()}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {unitLabel} ({sharePct}%)
                    </span>
                  </div>
                </div>
                <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${widthPct}%`, backgroundColor: barColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const InfographicVerticalBarCard: React.FC<{
  title: string;
  subtitle?: string;
  series: ChartSeriesItem[];
  primaryLabel?: string;
  secondaryLabel?: string;
  resolvedAccent?: string;
  onItemClick?: (item: ChartSeriesItem) => void;
}> = ({
  title,
  subtitle,
  series,
  primaryLabel = 'จำนวนรายการ',
  secondaryLabel,
  resolvedAccent = '#d97706',
  onItemClick
}) => {
  const maxVal = Math.max(1, ...series.map(s => Math.max(s.value, s.secondary || 0)));

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">{title}</h3>
          {subtitle && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
            <span className="w-3 h-3 rounded-xs inline-block" style={{ backgroundColor: resolvedAccent }} />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <span className="w-3 h-3 rounded-xs bg-teal-600 inline-block" />
              {secondaryLabel}
            </span>
          )}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">ยังไม่มีข้อมูลสำหรับแสดงกราฟ</div>
      ) : (
        <div className="w-full overflow-x-auto">
          <div className="min-w-[520px] h-60 flex items-end justify-between gap-2 pt-8 pb-2 px-3 border-b border-slate-200 dark:border-slate-700/80">
            {series.map((item, i) => {
              const h1 = Math.round((item.value / maxVal) * 100);
              const h2 = item.secondary !== undefined ? Math.round((item.secondary / maxVal) * 100) : 0;
              return (
                <div
                  key={`${item.label}_${i}`}
                  onClick={() => onItemClick?.(item)}
                  className={`flex-1 flex flex-col items-center gap-1.5 h-full justify-end min-w-0 ${
                    onItemClick ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg px-0.5 transition' : ''
                  }`}
                >
                  <div className="flex items-end justify-center gap-1 w-full h-40">
                    <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[28px]">
                      <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 tabular-nums mb-0.5">
                        {item.value > 0 ? item.value.toLocaleString() : ''}
                      </span>
                      <div
                        className={`w-full rounded-t-md transition-all ${item.value > 0 ? '' : 'bg-slate-200 dark:bg-slate-700'}`}
                        style={{
                          height: `${item.value > 0 ? Math.max(8, h1) : 2}%`,
                          backgroundColor: item.value > 0 ? item.color || resolvedAccent : undefined
                        }}
                      />
                    </div>
                    {secondaryLabel && (
                      <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[28px]">
                        <span className="text-[10px] font-bold text-teal-700 dark:text-teal-300 tabular-nums mb-0.5">
                          {(item.secondary || 0) > 0 ? (item.secondary || 0).toLocaleString() : ''}
                        </span>
                        <div
                          className="w-full rounded-t-md transition-all bg-teal-600"
                          style={{
                            height: `${(item.secondary || 0) > 0 ? Math.max(8, h2) : 2}%`,
                            opacity: (item.secondary || 0) > 0 ? 1 : 0.2
                          }}
                        />
                      </div>
                    )}
                  </div>
                  <span
                    className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate max-w-full"
                    title={item.label}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
