import { useEffect, useState } from "react";

const QUERY = "(min-width: 768px)";

/** True on tablets and computers (the side panel layout), false on phones (bottom sheet). */
export function useIsDesktop(): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const onChange = () => setMatches(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return matches;
}
