import { useQuery } from "@tanstack/react-query";
import { fetchHealth } from "./api";

// Placeholder screen for Phase 0. UI strings move to i18next translation files in Phase 3.
export function App() {
  const { data, isPending, isError } = useQuery({ queryKey: ["health"], queryFn: fetchHealth });

  let statusText = "Перевірка зв'язку з сервером…";
  if (isError) statusText = "Сервер недоступний";
  else if (data) {
    statusText = data.db === "up" ? "Сервер і база працюють" : "Сервер працює, база недоступна";
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-bold">Smart Parking Lviv</h1>
      <p
        role="status"
        aria-busy={isPending}
        className="rounded-lg border border-slate-300 p-4 text-base"
      >
        {statusText}
      </p>
    </main>
  );
}
