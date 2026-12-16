import Link from "next/link";

export interface BarItem {
  label: string;
  value: number;
  /** Bar color (a CSS color or variable). Text always stays in text color. */
  color?: string;
  href?: string;
}

/**
 * Horizontal bars, one per row: label on the left, value at the bar's end.
 * All bars share one scale (the biggest value fills the row).
 */
export function BarList({
  items,
  label,
}: {
  items: BarItem[];
  /** What the bars count, for screen readers: "Serveurs par fournisseur". */
  label: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);

  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {items.map((item) => {
        const name = item.href ? (
          <Link href={item.href} className="hover:underline">
            {item.label}
          </Link>
        ) : (
          item.label
        );
        return (
          <li
            key={item.label}
            className="grid grid-cols-[7rem_1fr] items-center gap-3 text-sm"
            title={`${item.label} : ${item.value}`}
          >
            <span className="truncate text-muted-foreground">{name}</span>
            <span className="flex items-center gap-2">
              {/* Thin bar, rounded at its end only, square on the baseline. */}
              <span
                className="h-2.5 rounded-r-[4px]"
                style={{
                  width: `${(item.value / max) * 85}%`,
                  minWidth: item.value > 0 ? 4 : 0,
                  background: item.color ?? "var(--series-1)",
                }}
                aria-hidden
              />
              <span className="font-medium tabular-nums">{item.value}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
