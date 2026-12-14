"use client";

import { Button } from "@/components/ui/button";

/** Opens the browser's print dialog for the report on screen (the print styles hide the app around it). */
export function PrintButton() {
  return (
    <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => window.print()}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 9V2h12v7" />
        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <rect width="12" height="8" x="6" y="14" />
      </svg>
      Print
    </Button>
  );
}
