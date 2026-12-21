import React from "react";

export function SkeletonLine({
  className = "",
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      style={style}
      className={`block rounded-[4px] skeleton-shimmer ${className}`}
    />
  );
}

export function ListRowSkeleton({
  rows = 4,
  label = "Loading items",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-label={label}
      className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-hairline)] overflow-hidden"
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center justify-between gap-4 p-4 sm:p-5"
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-full shrink-0 skeleton-shimmer"
            />
            <div className="space-y-2 min-w-0 flex-1">
              <SkeletonLine className="h-3.5 w-2/5 max-w-[14rem]" />
              <SkeletonLine className="h-3 w-1/4 max-w-[9rem]" />
            </div>
          </div>
          <SkeletonLine className="h-7 w-20 rounded-[var(--radius-button)] shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function TableRowsSkeleton({
  rows = 4,
  columns = 5,
  label = "Loading table",
}: {
  rows?: number;
  columns?: number;
  label?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-label={label}
      className="w-full overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
    >
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 px-4 py-3 flex items-center gap-4">
        {Array.from({ length: columns }).map((_, c) => (
          <SkeletonLine
            key={c}
            className={`h-3 ${c === 0 ? "w-28" : "w-16"} ${
              c === columns - 1 ? "ml-auto" : ""
            }`}
          />
        ))}
      </div>
      <div className="divide-y divide-[var(--border-hairline)]">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="px-4 py-3.5 flex items-center gap-4">
            <SkeletonLine className="h-3.5 w-44 max-w-[35%]" />
            {Array.from({ length: Math.max(0, columns - 2) }).map((__, c) => (
              <SkeletonLine key={c} className="h-3 w-16 hidden sm:block" />
            ))}
            <SkeletonLine className="h-3.5 w-14 ml-auto" />
          </div>
        ))}
      </div>
    </div>
  );
}
