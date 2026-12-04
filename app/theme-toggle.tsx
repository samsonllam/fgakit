"use client";

import { useEffect, useState } from "react";
import { MoonIcon, SunIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {
      // The theme still applies for this page view.
    }
    setDark(next);
  }
  return <Button type="button" variant="ghost" size="icon" aria-label="Dark theme" aria-pressed={dark} onClick={toggle}>
    {dark ? <MoonIcon /> : <SunIcon />}
  </Button>;
}
