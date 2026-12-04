"use client";

import { useEffect, useRef } from "react";
import { useTrayActionState } from "@/components/ui/tray";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { MOVABLE_STAGES, PIPELINE_STAGES, type PipelineStage } from "@/domain/proposals/stages";
import {
  archiveProposal,
  removeProposalLine,
  setCandidateStage,
  setProposalStatus,
  type ProposalActionState,
} from "@/server/proposals/actions";

const idle: ProposalActionState = { status: "idle" };

function Feedback({ state }: { state: ProposalActionState }) {
  return (
    <div aria-live="polite" className="min-h-6">
      {state.status === "error" && (
        <p role="alert" className="text-body-md text-danger">
          {state.message}
        </p>
      )}
      {state.status === "ok" && (
        <p className="text-body-md text-action-secondary">{state.message}</p>
      )}
    </div>
  );
}

/**
 * The stage as a dropdown that saves when a new stage is picked. Saving waits a moment after
 * the last change, so arrowing through the options with a keyboard saves once, not per step.
 * Every movable stage can be picked again, so a slip is undone the same way.
 */
export function StageSelect({
  workspaceId,
  candidateId,
  version,
  stage,
}: {
  workspaceId: string;
  candidateId: string;
  version: number;
  stage: PipelineStage;
}) {
  const [state, action, pending] = useTrayActionState(setCandidateStage, idle);
  const formRef = useRef<HTMLFormElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <form ref={formRef} action={action} className="w-full space-y-1" aria-busy={pending}>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="candidateId" value={candidateId} />
      <input type="hidden" name="version" value={version} />
      <SelectField
        label="Stage"
        name="stage"
        defaultValue={stage}
        key={`${stage}-${version}`}
        hint="Saves when you pick one. Booking is recorded separately, with its costs."
        onChange={() => {
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => formRef.current?.requestSubmit(), 600);
        }}
      >
        {PIPELINE_STAGES.filter((s) => MOVABLE_STAGES.includes(s.value) || s.value === stage).map(
          (s) => (
            <option key={s.value} value={s.value} disabled={!MOVABLE_STAGES.includes(s.value)}>
              {s.label}
            </option>
          ),
        )}
      </SelectField>
      <div aria-live="polite" className="min-h-6 text-body-md">
        {pending ? (
          <p className="text-ink-muted">Saving…</p>
        ) : state.status === "error" ? (
          <p role="alert" className="text-danger">
            {state.message}
          </p>
        ) : state.status === "ok" ? (
          <p className="text-action-secondary">{state.message}</p>
        ) : null}
      </div>
    </form>
  );
}

export function ProposalStatusForm({
  workspaceId,
  proposalId,
  version,
  status,
}: {
  workspaceId: string;
  proposalId: string;
  version: number;
  status: "open" | "declined";
}) {
  const [state, action, pending] = useTrayActionState(setProposalStatus, idle);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="proposalId" value={proposalId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="status" value={status === "open" ? "declined" : "open"} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {status === "open" ? "Mark this quote as passed" : "Reopen this quote"}
      </Button>
      <Feedback state={state} />
    </form>
  );
}

export function ArchiveProposalForm({
  workspaceId,
  candidateId,
  proposalId,
  version,
}: {
  workspaceId: string;
  candidateId: string;
  proposalId: string;
  version: number;
}) {
  const [state, action, pending] = useTrayActionState(archiveProposal, idle);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="candidateId" value={candidateId} />
      <input type="hidden" name="proposalId" value={proposalId} />
      <input type="hidden" name="version" value={version} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Removing…" : "Remove this quote"}
      </Button>
      <Feedback state={state} />
    </form>
  );
}

export function RemoveLineForm({
  workspaceId,
  lineId,
  version,
  name,
}: {
  workspaceId: string;
  lineId: string;
  version: number;
  name: string;
}) {
  const [state, action, pending] = useTrayActionState(removeProposalLine, idle);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="lineId" value={lineId} />
      <input type="hidden" name="version" value={version} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Removing…" : "Remove"}
        <span className="sr-only"> {name}</span>
      </Button>
      <Feedback state={state} />
    </form>
  );
}
