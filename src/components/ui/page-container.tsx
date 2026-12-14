import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Width and padding for a page that is NOT inside the company application shell (sign-in, company list, account
 * pages, errors). The root layout no longer constrains the page width, so every such page wraps its content in this.
 * `narrow` is for forms and single cards; the default suits lists.
 */
export function PageContainer({
  narrow = false,
  className,
  ...props
}: ComponentProps<"div"> & { narrow?: boolean }) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-4 py-8 sm:px-6 sm:py-10",
        narrow ? "max-w-xl" : "max-w-5xl",
        className,
      )}
      {...props}
    />
  );
}
