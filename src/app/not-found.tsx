import Link from "next/link";
import { Icon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";

/**
 * The ONE page shown for a missing page, a company that does not exist AND a company the user may not open: the
 * three must be indistinguishable (SD-12), so this component says nothing specific.
 */
export default function NotFound() {
  return (
    <PageContainer narrow className="max-w-lg sm:py-16">
      <section className="bg-card rounded-lg border px-5 py-8 text-center sm:px-10 sm:py-10">
        <div className="flex flex-col items-center gap-5">
          <span
            aria-hidden="true"
            className="bg-accent text-accent-foreground grid size-11 place-items-center rounded-lg"
          >
            <Icon name="search" className="size-5" />
          </span>
          <div className="space-y-2">
            <p aria-hidden="true" className="text-muted-foreground text-xs font-medium tracking-wide">
              Error 404
            </p>
            <h1 className="text-xl font-semibold tracking-tight">Page not found</h1>
            <p className="text-muted-foreground mx-auto max-w-sm text-sm">
              This page does not exist, or you do not have access to it. Check the address, or go back to your companies
              and open the company from there.
            </p>
          </div>
          <Link href="/companies" className={buttonVariants({ className: "h-11 w-full sm:h-9 sm:w-auto" })}>
            Back to your companies
          </Link>
        </div>
      </section>
    </PageContainer>
  );
}
