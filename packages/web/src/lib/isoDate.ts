export function isoToLocalDate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function localPartsToIso(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const DOT_VAR: Record<string, string> = {
  none: "--dot-none",
  red: "--dot-red",
  yellow: "--dot-yellow",
  green: "--dot-green",
  blue: "--dot-blue",
};

export function dotColor(name: string): string {
  const variable = DOT_VAR[name] ?? DOT_VAR.none;
  const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return value || "#1c1c1e";
}
