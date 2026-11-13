import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

export function buttonClass(variant: Variant = "secondary", size: Size = "md", extra?: string) {
  return cx(
    "inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors select-none",
    "disabled:opacity-50 disabled:pointer-events-none",
    size === "md" ? "h-10 px-4 text-[0.9rem] rounded-[6px]" : "h-8 px-3 text-[0.82rem] rounded-[5px]",
    variant === "primary" && "bg-btn text-btn-ink hover:opacity-90",
    variant === "secondary" && "border border-line-strong bg-surface text-ink hover:bg-sunken",
    variant === "ghost" && "text-ink-2 hover:bg-sunken hover:text-ink",
    variant === "danger" && "border border-line-strong bg-surface text-bad hover:bg-bad-soft",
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
    <header className="flex flex-col gap-5 border-b border-line pb-7 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-3">{eyebrow}</div>}
        <h1 className="text-[2rem] font-semibold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[2.6rem]">{title}</h1>
        {description && <p className="mt-3 max-w-2xl text-[0.98rem] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Section({ title, description, actions, children, className }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("py-8", className)}>
      {(title || actions) && (
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            {title && <h2 className="text-[1.3rem] font-semibold tracking-[-0.015em]">{title}</h2>}
            {description && <p className="mt-1 text-[0.92rem] text-muted">{description}</p>}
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
    <div className={cx("rounded-[8px] border border-line bg-surface", className)} {...props}>
      {children}
    </div>
  );
}

type Tone = "neutral" | "accent" | "good" | "warn" | "bad" | "outline";
export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[2px] text-[0.74rem] font-medium leading-5",
        tone === "neutral" && "bg-sunken text-ink-2",
        tone === "accent" && "bg-accent-soft text-accent",
        tone === "good" && "bg-good-soft text-good",
        tone === "warn" && "bg-warn-soft text-warn",
        tone === "bad" && "bg-bad-soft text-bad",
        tone === "outline" && "border border-line-strong text-muted",
        className,
      )}
    >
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
  const tone = scoreTone(score);
  return (
    <div
      title={score === null ? "Not assessed yet" : estimated ? "Estimated suitability — not a full AI assessment" : "AI fit assessment"}
      className={cx(
        "flex shrink-0 flex-col items-center justify-center rounded-[8px] font-semibold tabular-nums",
        size === "md" ? "h-12 w-12 text-[1.05rem]" : "h-16 w-16 text-[1.5rem]",
        tone === "good" && "bg-good-soft text-good",
        tone === "accent" && "bg-accent-soft text-accent",
        tone === "warn" && "bg-warn-soft text-warn",
        tone === "neutral" && "bg-sunken text-muted",
        tone === "outline" && "border border-dashed border-line-strong text-faint",
        estimated && score !== null && "border border-dashed border-current/30",
      )}
    >
      {score === null ? "–" : Math.round(score)}
      {estimated && score !== null && <span className="-mt-0.5 text-[0.55rem] font-medium uppercase tracking-wider opacity-70">est</span>}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-[8px] border border-dashed border-line-strong px-6 py-12 text-center">
      <p className="text-[1.05rem] font-semibold">{title}</p>
      {description && <p className="mx-auto mt-2 max-w-md text-[0.92rem] text-muted">{description}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function Field({ label, hint, children, className, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[0.86rem] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {hint && <p className="text-[0.8rem] text-muted">{hint}</p>}
    </div>
  );
}

const control =
  "w-full rounded-[6px] border border-line-strong bg-surface px-3 text-[0.94rem] text-ink placeholder:text-faint transition-colors focus:border-ink focus:outline-none";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cx(control, "h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cx(control, "py-2 leading-relaxed", className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cx(control, "h-10 appearance-none bg-[length:12px] bg-[right_12px_center] bg-no-repeat pr-8", className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%236c675e' stroke-width='1.6' fill='none'/%3E%3C/svg%3E\")" }} {...props}>
      {children}
    </select>
  );
}

export function Notice({ tone = "neutral", children, className }: { tone?: "neutral" | "good" | "warn" | "bad" | "accent"; children: ReactNode; className?: string }) {
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className={cx(
        "rounded-[6px] px-4 py-3 text-[0.9rem]",
        tone === "neutral" && "bg-sunken text-ink-2",
        tone === "good" && "bg-good-soft text-good",
        tone === "warn" && "bg-warn-soft text-warn",
        tone === "bad" && "bg-bad-soft text-bad",
        tone === "accent" && "bg-accent-soft text-accent",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Stat({ label, value, hint, href }: { label: ReactNode; value: ReactNode; hint?: ReactNode; href?: string }) {
  const inner = (
    <>
      <div className="text-[0.86rem] text-muted">{label}</div>
      <div className="mt-2 text-[2.1rem] font-semibold leading-none tracking-[-0.03em] tabular-nums">{value}</div>
      {hint && <div className="mt-2 text-[0.82rem] text-muted">{hint}</div>}
    </>
  );
  return href ? (
    <Link href={href} className="block rounded-[8px] border border-line bg-surface p-5 transition-colors hover:border-line-strong">
      {inner}
    </Link>
  ) : (
    <div className="rounded-[8px] border border-line bg-surface p-5">{inner}</div>
  );
}
