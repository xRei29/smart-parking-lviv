import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchGeocode, type Place } from "../api";
import { useDebounced } from "../hooks/useDebounced";

const MIN_CHARS = 3;

interface Props {
  onPick: (place: Place) => void;
}

/**
 * Address search (Photon via our API). Works as a simple combobox: type, pick from the list
 * with the mouse, or press Enter for the first result. If the search service is down, the
 * message tells the user to drop a pin on the map instead.
 */
export function AddressSearch({ onPick }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const term = useDebounced(text.trim());
  const inputId = useId();
  const listId = useId();
  const enabled = term.length >= MIN_CHARS;

  const search = useQuery({
    queryKey: ["geocode", term],
    queryFn: () => fetchGeocode(term),
    enabled,
    staleTime: 10 * 60_000,
  });

  const typing = text.trim() !== term; // the debounce has not fired yet
  const results = enabled && !typing ? (search.data?.results ?? []) : [];

  let message: string | null = null;
  if (text.trim().length > 0 && text.trim().length < MIN_CHARS) message = t("search.minChars");
  else if (enabled && (typing || search.isFetching)) message = t("search.loading");
  else if (enabled && (search.isError || search.data?.degraded)) message = t("search.degraded");
  else if (enabled && results.length === 0 && search.isSuccess) message = t("search.empty");

  const pick = (place: Place) => {
    onPick(place);
    setText("");
  };

  return (
    <div>
      <label htmlFor={inputId} className="mb-1 block text-sm font-semibold">
        {t("search.title")}
      </label>
      <input
        id={inputId}
        type="search"
        autoComplete="off"
        value={text}
        placeholder={t("search.placeholder")}
        aria-label={t("search.label")}
        aria-controls={listId}
        aria-expanded={results.length > 0}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && results[0]) pick(results[0]);
          if (event.key === "Escape") setText("");
        }}
        className="min-h-11 w-full rounded-card border border-line bg-surface px-3 text-base text-ink"
      />
      <p role="status" aria-live="polite" className="mt-1 text-sm text-ink-muted">
        {message}
      </p>
      {results.length > 0 && (
        <ul
          id={listId}
          aria-label={t("search.results")}
          className="mt-1 overflow-hidden rounded-card border border-line"
        >
          {results.map((place) => (
            <li
              key={`${place.lat},${place.lng},${place.label}`}
              className="border-b border-line last:border-0"
            >
              <button
                type="button"
                onClick={() => pick(place)}
                className="w-full px-3 py-2 text-left text-sm hover:bg-surface-muted"
              >
                {place.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
