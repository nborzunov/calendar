export function isoToLocalDate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function localPartsToIso(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export const DOT_COLOR: Record<string, string> = {
  none: "#1c1917",
  red: "#c62828",
  yellow: "#a37b00",
  green: "#2e7d32",
  blue: "#1565c0",
};
