import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";

/**
 * Page title block: optional back link, the one `<h1>` of the page (20px, semibold), a one-line description, an
 * optional `meta` row (status badges, counts, dates) and right-aligned actions that wrap below the title on a phone.
 */
export function PageHeader({
  title,
  description,
  back,
  actions,
  meta,
}: {
  title: string;
  description?: ReactNode;
  back?: { href: string; label: string };
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      {back ? (
        <Link
          href={back.href}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-1 inline-flex items-center gap-0.5 rounded-sm px-1 text-[13px] underline-offset-4 outline-none hover:underline focus-visible:ring-2"
        >
          <Icon name="chevron-left" className="size-3.5" /> {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl leading-7 font-semibold tracking-tight text-balance break-words">{title}</h1>
          {description ? <p className="text-muted-foreground max-w-2xl text-sm">{description}</p> : null}
          {meta ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-[13px]">{meta}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
