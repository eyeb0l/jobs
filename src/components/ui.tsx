import { ArrowUpRight, ChevronDown, CircleAlert, CircleCheck, Inbox, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { cloneElement, isValidElement, type ComponentProps, type ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "danger" | "destructive";
type Size = "sm" | "md";

export function buttonClass(variant: Variant = "secondary", size: Size = "md", extra?: string) {
  return cx(
    "inline-flex max-w-full items-center justify-center gap-2 rounded-lg py-2 text-center font-medium leading-snug select-none",
    "disabled:cursor-not-allowed disabled:opacity-55 aria-busy:cursor-progress",
    size === "md" ? "min-h-11 px-4 text-[0.92rem]" : "min-h-10 px-3 text-[0.86rem] md:min-h-9",
    variant === "primary" && "bg-btn text-btn-ink shadow-(--shadow) hover:bg-(--btn-hover) disabled:hover:bg-btn",
    variant === "secondary" && "border border-line-strong bg-surface text-ink-2 hover:border-faint hover:bg-sunken",
    variant === "ghost" && "text-ink-2 hover:bg-sunken hover:text-ink",
    variant === "destructive" && "bg-[#ad243d] text-white hover:bg-[#921d34]",
    variant === "danger" && "border border-line-strong bg-surface text-bad hover:border-bad hover:bg-bad-soft",
    extra,
  );
}

export function Button({ variant, size, className, ...props }: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClass(variant, size, className)} {...props} />;
}

export function LinkButton({ variant, size, className, ...props }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 flex-[1_1_21rem]">
        {eyebrow && <div className="eyebrow mb-2.5">{eyebrow}</div>}
        <h1 className="text-[2rem] font-semibold leading-[1.14] tracking-[-0.035em] text-ink sm:text-[2.5rem]">{title}</h1>
        {description && <p className="mt-2 max-w-[68ch] text-[0.96rem] leading-relaxed text-pretty text-muted">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Section({ title, description, actions, children, className, id }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cx("min-w-0 py-7", className)}>
      {(title || actions) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            {title && <h2 className="text-[1.25rem] font-semibold leading-snug tracking-[-0.02em]">{title}</h2>}
            {description && <p className="mt-1.5 max-w-[72ch] text-[0.92rem] text-muted">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Card({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div className={cx("panel min-w-0", className)} {...props}>
      {children}
    </div>
  );
}

type Tone = "neutral" | "accent" | "good" | "warn" | "bad" | "outline";
const tones: Record<Tone, string> = {
  neutral: "bg-sunken text-ink-2",
  accent: "bg-accent-soft text-accent",
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  outline: "border border-line-strong text-muted",
};

export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex max-w-full items-center gap-1 rounded-md px-2 py-0.5 text-[0.775rem] font-medium leading-5",
        tones[tone],
        className,
      )}>
      {children}
    </span>
  );
}

export function scoreTone(score: number | null): Tone {
  if (score === null) return "outline";
  if (score >= 70) return "good";
  if (score >= 50) return "accent";
  if (score >= 30) return "warn";
  return "neutral";
}

export function ScoreChip({ score, estimated, size = "md" }: { score: number | null; estimated?: boolean; size?: "md" | "lg" }) {
  const label = score === null ? "Not assessed yet" : estimated ? "Estimated fit" : "Assessed fit";
  return (
    <div
      title={label}
      className={cx(
        "flex shrink-0 flex-col items-center justify-center rounded-[0.7rem] font-semibold leading-tight tabular-nums",
        size === "md" ? "size-12 text-lg" : "size-16 text-2xl",
        tones[scoreTone(score)],
        estimated && score !== null && "border border-dashed border-current/40",
      )}>
      <span className="sr-only">{label} </span>
      {score === null ? "–" : Math.round(score)}
      {score !== null && <span aria-hidden className="text-[0.68rem] font-medium">{estimated ? "est" : "fit"}</span>}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="panel px-5 py-10 text-center">
      <Inbox size={28} className="mx-auto mb-3 text-accent" aria-hidden />
      <p className="text-lg font-semibold tracking-tight">{title}</p>
      {description && <p className="mx-auto mt-1.5 max-w-md text-[0.92rem] text-pretty text-muted">{description}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Field({ label, hint, children, className, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[0.9rem] font-medium text-ink-2">
        {label}
      </label>
      {hint && htmlFor && isValidElement<ComponentProps<"input">>(children) && children.props.id === htmlFor
        ? cloneElement(children, { "aria-describedby": cx(children.props["aria-describedby"], htmlFor + "-hint") })
        : children}
      {hint && <p id={htmlFor ? htmlFor + "-hint" : undefined} className="text-[0.84rem] text-muted">{hint}</p>}
    </div>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cx("control h-11 w-full", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cx("control w-full py-2 leading-relaxed", className)} {...props} />;
}

export function Select({ className, children, wrappedLabel, ...props }: ComponentProps<"select"> & { wrappedLabel?: string }) {
  return (
    <div className={cx("relative min-w-0", wrappedLabel && "rounded-lg focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent", className)}>
      {/* A native select cannot wrap a long version label. Keep the picker and its accessible name native. */}
      {wrappedLabel && <span aria-hidden className="control flex min-h-11 items-center py-2 pr-9 text-balance leading-snug">{wrappedLabel}</span>}
      <select className={cx("control w-full appearance-none", wrappedLabel ? "absolute inset-0 h-full cursor-pointer opacity-0" : "h-11")} {...props}>
        {children}
      </select>
      <ChevronDown size={16} aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted" />
    </div>
  );
}

const noticeIcons = { neutral: Info, good: CircleCheck, warn: TriangleAlert, bad: CircleAlert, accent: Info };
export function Notice({ tone = "neutral", children, className }: { tone?: keyof typeof noticeIcons; children: ReactNode; className?: string }) {
  const Icon = noticeIcons[tone];
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cx("flex min-w-0 items-start gap-2.5 rounded-[0.65rem] px-4 py-3 text-[0.91rem] leading-relaxed", tones[tone], className)}>
      <Icon size={17} className="mt-1" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Stat({ label, value, hint, href, icon }: { label: ReactNode; value: ReactNode; hint: ReactNode; href: string; icon: ReactNode }) {
  return (
    <Link href={href} className="group block min-w-0 border-line bg-surface p-4 even:border-l max-lg:nth-[n+3]:border-t lg:not-first:border-l hover:bg-accent-soft focus-visible:-outline-offset-4 sm:px-6 sm:py-5">
      <div className="flex items-center justify-between gap-1 text-[0.89rem] font-medium text-ink-2">
        <span className="inline-flex items-center gap-2"><span className="text-accent">{icon}</span>{label}</span>
        <ArrowUpRight size={16} aria-hidden className="hidden text-faint group-hover:text-accent sm:block" />
      </div>
      <div className="mt-2 text-[2rem] font-semibold leading-tight tracking-[-0.035em] tabular-nums">{value}</div>
      <div className="mt-1 text-[0.82rem] text-muted">{hint}</div>
    </Link>
  );
}
