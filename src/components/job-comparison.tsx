"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { cx, Select } from "./ui";

type Column = { id: string; title: string; company: string | null; href: string };
type Row = { label: string; cells: ReactNode[] };

/** Keep two columns readable on a phone. Picking the other visible job swaps them. */
export function JobComparison({ jobs, rows }: { jobs: Column[]; rows: Row[] }) {
  const [pair, setPair] = useState([0, 1]);
  const order = [...pair, ...jobs.map((_, i) => i).filter(i => !pair.includes(i))];
  const grid = cx("grid grid-cols-2", jobs.length === 3 && "lg:grid-cols-3", jobs.length === 4 && "lg:grid-cols-4");
  const cell = (index: number) => cx("min-w-0 px-3 py-3 sm:px-5 sm:py-4", index > 0 && "border-l border-line", index > 1 && "hidden lg:block");
  function show(column: number, next: number) {
    setPair(pair.map((value, i) => column === i ? next : value === next ? pair[column] : value));
  }
  return (
    <section aria-label="Job comparison" className="panel mt-6">
      <div className={cx(grid, "sticky top-[calc(4rem+1px)] z-10 rounded-t-xl border-b border-line bg-surface")}>
        {order.map((index, position) => {
          const job = jobs[index];
          return (
            <div key={job.id} className={cell(position)}>
              {jobs.length > 2 && position < 2 && (
                <Select aria-label={position ? "Right job" : "Left job"} value={index} wrappedLabel={`Job ${index + 1} of ${jobs.length}`} className="mb-2 lg:hidden"
                  onChange={e => show(position, Number(e.currentTarget.value))}>
                  {jobs.map((j, i) => <option key={j.id} value={i}>{i + 1}. {j.title}{j.company && ` · ${j.company}`}</option>)}
                </Select>
              )}
              <Link href={job.href} prefetch={false} className="line-clamp-3 font-semibold leading-snug text-accent hover:underline">{job.title}</Link>
              {job.company && <div className="mt-1 line-clamp-2 text-sm text-ink-2">{job.company}</div>}
            </div>
          );
        })}
      </div>
      <dl>
        {rows.map(row => (
          <div key={row.label} className={cx(grid, "text-sm")}>
            <dt className="col-span-full bg-sunken px-3 py-2 text-[0.82rem] font-semibold text-ink-2 sm:px-5">{row.label}</dt>
            {order.map((index, position) => (
              <dd key={jobs[index].id} className={cell(position)}>
                <span className="sr-only">{jobs[index].title} </span>
                {row.cells[index]}
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </section>
  );
}
