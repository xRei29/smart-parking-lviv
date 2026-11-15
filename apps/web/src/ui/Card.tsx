import type { HTMLAttributes } from "react";

/** A surface with a border and a soft shadow: the base block of every page. */
export function Card({ className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-card border border-line bg-surface p-4 shadow-card sm:p-5 ${className}`}
      {...rest}
    />
  );
}
