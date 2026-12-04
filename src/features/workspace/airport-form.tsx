"use client";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { useTrayActionState } from "@/components/ui/tray";
import { saveAirportDetails, type AirportState } from "@/server/workspace/airport";

const idle: AirportState = { status: "idle" };

export function AirportForm({
  workspaceId,
  version,
  minutes,
}: {
  workspaceId: string;
  version: number;
  minutes: number | null;
}) {
  const [state, action, pending] = useTrayActionState(saveAirportDetails, idle);
  const error = state.status === "error" ? state : undefined;
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="version" value={version} />
      <TextField
        label="Travel time (minutes)"
        name="minutes"
        inputMode="numeric"
        defaultValue={error?.value ?? minutes?.toString() ?? ""}
        error={error?.fieldError}
      />
      {error && !error.fieldError && (
        <p role="alert" className="text-body-md text-danger">
          {error.message}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save travel time"}
      </Button>
    </form>
  );
}
