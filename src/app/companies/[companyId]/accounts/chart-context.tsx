"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import type { GroupOption, NatureOption } from "./chart-model";

interface ChartContextValue {
  /** Every group of the company in tree order (the pickers and the move rules read this once, not once per row). */
  groups: readonly GroupOption[];
  natures: readonly NatureOption[];
  /** A confirmation shown at the top of the page, for forms that disappear when they succeed (e.g. the first group). */
  flash: (message: string) => void;
}

const ChartContext = createContext<ChartContextValue | null>(null);

/**
 * Holds the group list for the client-side forms and one page-level confirmation. The rows themselves are rendered
 * on the server and passed in as `children`.
 */
export function ChartProvider({
  groups,
  natures,
  children,
}: {
  groups: readonly GroupOption[];
  natures: readonly NatureOption[];
  children: ReactNode;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const flash = useCallback((next: string) => setMessage(next), []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 12000);
    return () => clearTimeout(timer);
  }, [message]);
  const value = useMemo(() => ({ groups, natures, flash }), [groups, natures, flash]);
  return (
    <ChartContext value={value}>
      <div className="space-y-4">
        {message ? (
          <Alert variant="success" role="status">
            {message}
          </Alert>
        ) : null}
        {children}
      </div>
    </ChartContext>
  );
}

export function useChart(): ChartContextValue {
  const value = useContext(ChartContext);
  if (!value) throw new Error("useChart must be used inside <ChartProvider>.");
  return value;
}
