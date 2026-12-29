import { useLayoutEffect, useState } from "react";
export type Appearance = "system" | "light" | "dark";
export const appearanceKey = "thala.appearance.v1";
function read(): Appearance {
  try {
    const value = window.localStorage.getItem(appearanceKey);
    return value === "light" || value === "dark" || value === "system" ? value : "light";
  } catch {
    return "light";
  }
}
export function useAppearance() {
  const [appearance, setAppearance] = useState<Appearance>(read),
    [error, setError] = useState("");
  useLayoutEffect(() => {
    const query =
      typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
    const update = () => {
      document.documentElement.dataset.theme =
        appearance === "system" ? (query?.matches === true ? "dark" : "light") : appearance;
      document.documentElement.dataset.appearance = appearance;
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute(
          "content",
          document.documentElement.dataset.theme === "light" ? "#E9F2F2" : "#0A0F16",
        );
    };
    update();
    query?.addEventListener("change", update);
    return () => query?.removeEventListener("change", update);
  }, [appearance]);
  function choose(value: Appearance) {
    setAppearance(value);
    try {
      window.localStorage.setItem(appearanceKey, value);
      setError("");
    } catch {
      setError(
        "Appearance changed for this session, but this browser could not save the preference.",
      );
    }
  }
  return { appearance, choose, error };
}
