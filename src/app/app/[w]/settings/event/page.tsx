import type { Metadata } from "next";
import { listTimeZones, minorToMajorInput } from "@/domain/wedding/settings";
import { SettingsForm } from "@/features/workspace/settings-form";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadWeddingSettings } from "@/server/workspace/queries";
import { updateWorkspaceSettings } from "@/server/workspace/actions";

export const metadata: Metadata = { title: "Wedding details" };

export default async function EventSettingsPage({ params }: { params: Promise<{ w: string }> }) {
  const access = await requireWorkspace((await params).w);
  const s = await loadWeddingSettings(access.wedding.id);
  const canEdit = hasCapability(access, "settings.edit");
  const zones = listTimeZones();
  return (
    <div className="max-w-xl space-y-6">
      <header className="workspace-page-summary space-y-2">
        <h1 className="font-serif text-headline-mobile wrap-anywhere md:text-headline-lg">
          Wedding details
        </h1>
        <p className="text-body-lg text-ink-muted">
          Your names, date, location and targets here feed the rest of your plan. Leave anything
          blank until you know it.
        </p>
      </header>
      <SettingsForm
        action={updateWorkspaceSettings}
        timeZones={zones.includes(s.timezone) ? zones : [...zones, s.timezone]}
        submitLabel="Save changes"
        pendingLabel="Saving…"
        readOnly={!canEdit}
        hidden={{ workspaceId: s.id, version: String(s.version) }}
        defaults={{
          partnerOneName: s.partnerOneName ?? "",
          partnerTwoName: s.partnerTwoName ?? "",
          name: s.name,
          date: s.date ?? "",
          timezone: s.timezone,
          baseCurrency: s.baseCurrency,
          targetBudget: minorToMajorInput(s.targetBudgetMinor, s.baseCurrency),
          targetGuestCount: s.targetGuestCount === null ? "" : String(s.targetGuestCount),
          location: s.location ?? "",
        }}
      />
    </div>
  );
}
