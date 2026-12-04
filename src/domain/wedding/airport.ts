export function parseAirportTravelMinutes(value: string) {
  const minutes = value.trim();
  if (!minutes) return { ok: true, minutes: null } as const;
  if (!/^\d{1,4}$/.test(minutes) || Number(minutes) > 1440) {
    return { ok: false, error: "Enter a whole number from 0 to 1,440." } as const;
  }
  return { ok: true, minutes: Number(minutes) } as const;
}
