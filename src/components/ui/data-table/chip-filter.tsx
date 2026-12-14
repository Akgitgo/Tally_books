"use client";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { chipActiveClass, chipClass, chipGroupClass, chipIdleClass } from "./styles";
import { ChipLabel } from "./toolbar";

export interface ChipFilterOption {
  label: string;
  /** `null` is the "everything" option. */
  value: string | null;
}

/**
 * Chips that filter a list held in the browser (a small table): toggle buttons, one value at a time. For a list whose
 * filter lives in the URL use the link-based `FilterChips` instead.
 */
export function ChipFilter({
  label,
  heading,
  options,
  value,
  onChange,
}: {
  label: string;
  heading?: string;
  options: readonly ChipFilterOption[];
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  return (
    <div role="group" aria-label={label} className={chipGroupClass}>
      {heading ? <ChipLabel>{heading}</ChipLabel> : null}
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.label}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(chipClass, active ? chipActiveClass : chipIdleClass)}
          >
            {active ? <Icon name="check" className="size-3.5" /> : null}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
