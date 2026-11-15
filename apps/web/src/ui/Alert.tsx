import type { ReactNode } from "react";

const TONES = {
  warning: "bg-warning-bg text-warning-text",
  danger: "bg-danger-bg text-danger-text",
  success: "bg-success-bg text-success-text",
};

export function Alert({
  tone = "warning",
  children,
  className = "",
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div role="alert" className={`rounded-control px-3 py-2 text-sm ${TONES[tone]} ${className}`}>
      {children}
    </div>
  );
}
