import { z } from "zod";

export const planningTextFields = [
  { key: "dates", label: "Preferred dates or seasons" },
  {
    key: "regions",
    label: "Preferred regions",
    hint: "Areas you are searching for venues and vendors, one per line. Saved venues and vendors are checked against them. Your wedding's own location is in Wedding details.",
  },
  {
    key: "guestNeeds",
    label: "Accommodation and accessibility needs",
    hint: "List general requirements without naming individual guests.",
  },
  { key: "priorities", label: "Priorities and non-negotiables" },
] as const;

const text = z
  .string()
  .trim()
  .min(1)
  .refine((value) => [...value].length <= 600)
  .optional();
export const planningPreferencesSchema = z
  .object({
    dates: text,
    regions: text,
    guestNeeds: text,
    priorities: text,
    airportMinutes: z.number().int().min(1).max(720).optional(),
  })
  .strict();

export type PlanningPreferences = z.infer<typeof planningPreferencesSchema>;
