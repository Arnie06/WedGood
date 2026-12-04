"use client";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { useTrayActionState } from "@/components/ui/tray";
import { MAX_REGION_NAME } from "@/domain/places/regions";
import {
  addRegion,
  removeRegion,
  renameRegion,
  type RegionActionState,
} from "@/server/places/region-actions";

const IDLE: RegionActionState = { status: "idle" };

function Message({ state }: { state: RegionActionState }) {
  return (
    <div aria-live="polite" className="min-h-6">
      {state.status === "error" && !state.fieldError && (
        <p role="alert" className="text-body-md text-danger">
          {state.message}
        </p>
      )}
    </div>
  );
}

/** Add a region, or rename one when `region` is given. */
export function RegionForm({
  workspaceId,
  regionId,
  region,
}: {
  workspaceId: string;
  /** A fresh id for a new region, so a double submit adds it once. */
  regionId: string;
  region?: { name: string; version: number } | undefined;
}) {
  const [state, formAction, pending] = useTrayActionState(region ? renameRegion : addRegion, IDLE);
  return (
    <form action={formAction} className="space-y-5" noValidate>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="regionId" value={regionId} />
      {region && <input type="hidden" name="version" value={region.version} />}
      <TextField
        label="Name"
        name="name"
        required
        maxLength={MAX_REGION_NAME}
        autoComplete="off"
        placeholder="e.g. Wine country"
        defaultValue={region?.name ?? ""}
        error={state.status === "error" ? state.fieldError : undefined}
      />
      <Message state={state} />
      <Button type="submit" variant="primary" disabled={pending} className="w-full sm:w-auto">
        {pending ? "Saving…" : region ? "Save name" : "Add region"}
      </Button>
    </form>
  );
}

export function RemoveRegionForm({
  workspaceId,
  regionId,
  version,
  name,
  inUse,
}: {
  workspaceId: string;
  regionId: string;
  version: number;
  name: string;
  inUse: number;
}) {
  const [state, formAction, pending] = useTrayActionState(removeRegion, IDLE);
  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="regionId" value={regionId} />
      <input type="hidden" name="version" value={version} />
      <p className="text-body-md">
        {inUse === 0
          ? `No saved venue or vendor is in ${name}.`
          : `${inUse} saved ${inUse === 1 ? "venue or vendor is" : "venues and vendors are"} in ${name}. ${
              inUse === 1 ? "It" : "They"
            } will have no region until you choose another.`}
      </p>
      <Message state={state} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Removing…" : `Remove ${name}`}
      </Button>
    </form>
  );
}
