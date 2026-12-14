import { Icon, type IconName } from "@/components/icons";

/** The ledger-grid glyph (decorative inline SVG) in a rounded square, inverted for use on the primary colour. */
function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="bg-primary-foreground text-primary grid size-9 shrink-0 place-items-center rounded-lg"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M4 10h16M10 10v10" />
      </svg>
    </span>
  );
}

/** What the product does, in three plain statements. Each one describes something the application really has. */
const POINTS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "building",
    title: "Multi-company books",
    text: "Keep each company's ledgers, vouchers and financial years separate, and move between them with one sign-in.",
  },
  {
    icon: "shield",
    title: "Role-based access, with an audit trail",
    text: "Owners decide who can view, enter or post. Changes are recorded with who made them and when.",
  },
  {
    icon: "book",
    title: "Built for Indian businesses",
    text: "Amounts in rupees with lakh and crore grouping, and a financial year that starts in April by default.",
  },
];

/** The calm brand panel beside the sign-in card. Large screens only: phones get the card with the brand on top. */
export function BrandPanel() {
  return (
    <aside
      aria-label="About Khata Grid"
      className="bg-primary text-primary-foreground hidden flex-col justify-between gap-12 p-10 lg:flex xl:p-12"
    >
      <div className="flex items-center gap-2.5">
        <BrandMark />
        <span className="text-base font-semibold tracking-tight">Khata Grid</span>
      </div>
      <div className="space-y-8">
        <p className="max-w-xs text-2xl leading-8 font-semibold tracking-tight text-balance">
          Accounts for every company you manage, in one place.
        </p>
        <ul className="space-y-5">
          {POINTS.map((p) => (
            <li key={p.title} className="flex gap-3.5">
              <span
                aria-hidden="true"
                className="bg-primary-foreground/10 grid size-9 shrink-0 place-items-center rounded-lg"
              >
                <Icon name={p.icon} className="size-[18px]" />
              </span>
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold">{p.title}</p>
                <p className="text-primary-foreground/80 text-[13px] leading-5">{p.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
