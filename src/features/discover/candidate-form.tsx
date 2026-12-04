"use client";

import { ChevronDown, LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { RemoveRecordButton } from "@/components/ui/remove-record-button";
import { useTrayActionState } from "@/components/ui/tray";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { RichNoteField, type RichNoteHandle } from "@/components/ui/rich-note-field";
import { TextField } from "@/components/ui/text-field";
import { PRICE_BASES, VENDOR_CATEGORIES, type CandidateKind } from "@/domain/candidates/categories";
import {
  AVAILABILITY_OPTIONS,
  availabilityLabel,
  displayHost,
  type CandidateField,
} from "@/domain/candidates/input";
import { MAX_CATEGORY_LENGTH } from "@/domain/collections/categories";
import { applyLookup, type LookupFormValues } from "@/domain/links/apply";
import type { Region } from "@/domain/places/regions";
import { PLACE_FIELDS, type PlaceField } from "@/domain/places/input";
import { shortDate } from "@/features/plan/format";
import {
  EMPTY_PLACE_DEFAULTS,
  PlaceFields,
  type PlaceDefaults,
  type PlaceFieldsHandle,
  type SavedPlaceInfo,
} from "./place-fields";
import { IMAGE_MIME_TYPES, MAX_IMAGE_BYTES } from "@/domain/design/board";
import type { CandidateActionState } from "@/server/candidates/actions";
import { lookupLink, type LookupPhoto } from "@/server/links/actions";

/** Plain fields of the form; the location part has its own defaults (`PlaceDefaults`). */
export type CandidateFormDefaults = Record<Exclude<CandidateField, PlaceField>, string> & {
  place: PlaceDefaults;
};

export const EMPTY_CANDIDATE_DEFAULTS: CandidateFormDefaults = {
  name: "",
  category: "",
  venueCategory: "",
  sourceUrl: "",
  sourceCheckedOn: "",
  place: EMPTY_PLACE_DEFAULTS,
  pricingDisplay: "",
  price: "",
  priceBasis: "",
  notes: "",
  seatedCapacity: "",
  ceremonyCapacity: "",
  generalEmail: "",
  contactName: "",
  contactEmail: "",
  contactWebsite: "",
  maxGuests: "",
  availability: "",
  availabilityNote: "",
};

/** The photo already saved on the record, on Edit. `url` is null when previews are off. */
export type SavedPhoto = { url: string | null };

type Action = (state: CandidateActionState, form: FormData) => Promise<CandidateActionState>;

/** The photo chosen in the form, kept in state so a failed save does not lose it. */
type ChosenPhoto = { file: File; previewUrl: string; source: "website" | "upload" };

/** Plain inputs the lookup may fill, in form order; rich notes are handled separately. */
const LOOKUP_INPUTS = [
  "name",
  "category",
  "sourceUrl",
  "maxGuests",
  "seatedCapacity",
  "ceremonyCapacity",
  "contactWebsite",
  "generalEmail",
] as const satisfies readonly (keyof LookupFormValues)[];

function websitePhotoFile(photo: LookupPhoto, host: string): File | null {
  const base64 = photo.dataUrl.split(",", 2)[1];
  if (!base64) return null;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
  return new File([bytes], `${host || "website"}-photo.${ext}`, { type: photo.mime });
}

function Section({
  legend,
  description,
  children,
}: {
  legend: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <fieldset className="min-w-0 space-y-5 rounded-card border border-border-hairline p-4">
      <legend className="px-1 text-label-lg font-semibold">{legend}</legend>
      {description && <p className="-mt-2 text-body-sm text-ink-muted">{description}</p>}
      {children}
    </fieldset>
  );
}

/** The optional sections, each a collapsible panel. */
type SectionKey = "place" | "guests" | "price" | "contact" | "notes";
const CLOSED: Record<SectionKey, boolean> = {
  place: false,
  guests: false,
  price: false,
  contact: false,
  notes: false,
};
const SECTION_FIELDS: Record<SectionKey, readonly string[]> = {
  place: PLACE_FIELDS,
  guests: ["maxGuests", "seatedCapacity", "ceremonyCapacity", "availability", "availabilityNote"],
  price: ["price", "priceBasis", "pricingDisplay"],
  contact: ["contactWebsite", "generalEmail", "contactName", "contactEmail"],
  notes: ["notes"],
};
/** Which section each label `applyLookup` (or the address offer) reports lives in. */
const FILLED_SECTION: Record<string, SectionKey> = {
  Address: "place",
  "Address (please check it)": "place",
  "Max guests": "guests",
  "Seated capacity": "guests",
  "Ceremony capacity": "guests",
  "Pricing note": "price",
  Website: "contact",
  "General email": "contact",
  Notes: "notes",
};

function Accordion({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  /** A short line of what is saved, shown under the title. */
  summary?: string | undefined;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <details
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
      className="group min-w-0 rounded-card border border-border-hairline"
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-card px-4 py-3 hover:bg-surface-sunken [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span id={titleId} className="block text-label-lg font-semibold">
            {title}
          </span>
          {summary && <span className="block truncate text-body-sm text-ink-muted">{summary}</span>}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 text-ink-muted transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div
        role="group"
        aria-labelledby={titleId}
        className="space-y-5 border-t border-border-hairline p-4"
      >
        {children}
      </div>
    </details>
  );
}

/** What a closed section holds, from the saved values (Edit). */
function summaries(d: CandidateFormDefaults, currency: string): Record<SectionKey, string> {
  const join = (parts: (string | false | null | undefined)[]) =>
    parts.filter((p): p is string => Boolean(p)).join(" · ");
  return {
    place: join([[d.place.street, d.place.locality].filter(Boolean).join(", "), d.place.country]),
    guests: join([
      d.maxGuests && `Up to ${d.maxGuests} guests`,
      d.seatedCapacity && `Seats ${d.seatedCapacity}`,
      d.availability && availabilityLabel(d.availability as never),
    ]),
    price: join([d.price && `${d.price} ${currency}`, d.pricingDisplay && "Pricing note"]),
    contact: join([
      d.contactWebsite && displayHost(d.contactWebsite),
      d.generalEmail,
      d.contactName,
    ]),
    notes: d.notes ? "Notes added" : "",
  };
}

/** Add and edit share one form; edits carry the candidate id and last-seen version. */
export function CandidateForm({
  action,
  kind,
  currency,
  defaults,
  hidden,
  submitLabel,
  pendingLabel,
  lookupWorkspaceId,
  regions,
  savedPlace,
  savedPhoto = null,
  venueCategories = [],
  remove,
}: {
  action: Action;
  kind: CandidateKind;
  currency: string;
  defaults: CandidateFormDefaults;
  hidden: Record<string, string>;
  submitLabel: string;
  pendingLabel: string;
  /** When set, the form offers "Fill from website" (ADR-029, ADR-043). */
  lookupWorkspaceId?: string;
  /** The couple's regions to choose from (ADR-043). */
  regions: readonly Region[];
  /** What is saved about the location, on Edit. */
  savedPlace?: SavedPlaceInfo | undefined;
  /** The record's current photo, on Edit; null when it has none. */
  savedPhoto?: SavedPhoto | null;
  /** The couple's venue categories so far, offered as suggestions. */
  venueCategories?: readonly string[];
  /** On Edit: removes the record, from a button beside Save (the form carries its id and version). */
  remove?: { action: Action };
}) {
  const [state, formAction, pending] = useTrayActionState(action, {
    status: "idle",
  } as CandidateActionState);
  const echoed = state.status === "error" ? state.values : undefined;
  const errors = state.status === "error" ? state.fieldErrors : {};
  const v = (k: Exclude<CandidateField, PlaceField>) => echoed?.[k] ?? defaults[k];
  const placeRef = useRef<PlaceFieldsHandle>(null);
  const noun = kind === "venue" ? "venue" : "vendor";
  const notesRef = useRef<RichNoteHandle>(null);
  const pricingRef = useRef<RichNoteHandle>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const categoryListId = useId();
  const [websiteText, setWebsiteText] = useState(defaults.sourceUrl);
  const [checkedOn, setCheckedOn] = useState(v("sourceCheckedOn"));
  const [open, setOpen] = useState(CLOSED);
  const toggle = (key: SectionKey) => (next: boolean) =>
    setOpen((o) => (o[key] === next ? o : { ...o, [key]: next }));
  const saved = summaries(defaults, currency);
  // A section with a field error opens, so the error is never hidden.
  const [seenState, setSeenState] = useState(state);
  if (seenState !== state) {
    setSeenState(state);
    if (state.status === "error") {
      const keys = Object.keys(state.fieldErrors);
      setOpen((o) => {
        const next = { ...o };
        for (const k of Object.keys(SECTION_FIELDS) as SectionKey[])
          if (SECTION_FIELDS[k].some((f) => keys.includes(f))) next[k] = true;
        return next;
      });
    }
  }
  const [looking, startLookup] = useTransition();
  const [lookupNote, setLookupNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [photo, setPhoto] = useState<ChosenPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  /** The member chose to remove the saved photo (Edit). */
  const [removeSaved, setRemoveSaved] = useState(false);
  /** The member removed the website photo, so Save must not fetch it again. */
  const [declinedWebsitePhoto, setDeclinedWebsitePhoto] = useState(false);
  /** The page the lookup read and found no usable photo on; Save need not try it again. */
  const [noPhotoUrl, setNoPhotoUrl] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const keepsSavedPhoto = savedPhoto !== null && !removeSaved;

  // Uploaded files preview through an object URL; release it when it is replaced.
  useEffect(() => {
    const url = photo?.source === "upload" ? photo.previewUrl : null;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo]);

  function choosePhotoFile(file: File | undefined) {
    setPhotoError(null);
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setPhotoError("Choose an image up to 5 MB.");
      return;
    }
    if (!(IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
      setPhotoError("Only JPEG, PNG and WebP images are accepted.");
      return;
    }
    setPhoto({ file, previewUrl: URL.createObjectURL(file), source: "upload" });
  }

  function clearFileInput() {
    if (photoInputRef.current) photoInputRef.current.value = "";
  }

  /** Drops the newly chosen photo; the saved one (if any) shows again. */
  function discardChosenPhoto() {
    if (photo?.source === "website") setDeclinedWebsitePhoto(true);
    setPhoto(null);
    setPhotoError(null);
    clearFileInput();
  }

  /** Adds the chosen photo to what Save sends; the file input itself carries no name. */
  function submit(form: FormData) {
    if (photo) {
      form.set("photo", photo.file);
      form.set("photoSource", photo.source);
    } else if (removeSaved) {
      form.set("removePhoto", "1");
    }
    if (
      !photo &&
      (removeSaved ||
        declinedWebsitePhoto ||
        (noPhotoUrl !== null && form.get("sourceUrl") === noPhotoUrl))
    ) {
      form.set("skipWebsitePhoto", "1");
    }
    formAction(form);
  }

  /** Reads and writes the uncontrolled fields directly, so typed text is never lost. */
  function runLookup() {
    const form = formRef.current;
    if (!form || !lookupWorkspaceId) return;
    const field = (name: string) =>
      form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
    setLookupNote(null);
    startLookup(async () => {
      const result = await lookupLink(lookupWorkspaceId, websiteText);
      if (result.status === "error") {
        setLookupNote({ tone: "error", text: result.message });
        return;
      }
      const current: LookupFormValues = {
        name: "",
        sourceUrl: "",
        // A successful read is a fresh check, so the date is always today's.
        sourceCheckedOn: "",
        notes: notesRef.current?.getText() ?? "",
      };
      for (const k of LOOKUP_INPUTS) {
        const el = field(k);
        if (el) current[k] = el.value;
      }
      if (pricingRef.current) current.pricingDisplay = pricingRef.current.getText();

      // A photo the member chose or already saved is never replaced by the website's.
      let photoNote = "";
      const websiteFile =
        result.photo && photo?.source !== "upload" && !keepsSavedPhoto
          ? websitePhotoFile(result.photo, result.details.host)
          : null;
      if (websiteFile && result.photo) {
        setPhoto({ file: websiteFile, previewUrl: result.photo.dataUrl, source: "website" });
        setDeclinedWebsitePhoto(false);
        setNoPhotoUrl(null);
        setPhotoError(null);
        photoNote = " Added their photo.";
      } else if (!result.photo) {
        setNoPhotoUrl(result.finalUrl);
        if (photo?.source !== "upload" && !keepsSavedPhoto) {
          photoNote = " No usable photo found.";
        }
      } else if (keepsSavedPhoto) {
        photoNote = " Kept your photo.";
      }

      const today = new Date().toLocaleDateString("en-CA");
      const applied = applyLookup(current, result.details, result.finalUrl, today);
      setCheckedOn(today);
      for (const k of LOOKUP_INPUTS) {
        const el = field(k);
        const next = applied.values[k];
        if (el && next !== undefined && next !== current[k]) {
          el.value = next;
          el.setAttribute("data-just-added", "");
          window.setTimeout(() => el.removeAttribute("data-just-added"), 2500);
        }
      }
      if (applied.values.notes !== current.notes)
        notesRef.current?.replaceText(applied.values.notes);
      if (
        applied.values.pricingDisplay !== undefined &&
        applied.values.pricingDisplay !== current.pricingDisplay
      )
        pricingRef.current?.replaceText(applied.values.pricingDisplay);

      // The address fills only an empty address; what the member typed is kept.
      const place = placeRef.current;
      if (place && result.address.status !== "none") {
        if (place.isEmpty()) {
          const label = place.offer(result.address, result.finalUrl);
          if (label) applied.filled.splice(1, 0, label);
        } else {
          photoNote = " Kept the address you typed." + photoNote;
        }
      }
      const addressChoice =
        result.address.status === "ambiguous" ? " Choose the right address under Where it is." : "";
      const found = applied.filled.filter((f) => f !== "Source page" && f !== "Last checked");
      // Open every section something was filled into, so it can be checked.
      setOpen((o) => {
        const next = { ...o };
        for (const f of found) {
          const key = FILLED_SECTION[f];
          if (key) next[key] = true;
        }
        if (result.address.status === "ambiguous") next.place = true;
        return next;
      });
      const pages =
        result.details.pagesRead === 1 ? "Read 1 page" : `Read ${result.details.pagesRead} pages`;
      setLookupNote({
        tone: "ok",
        text:
          found.length === 0
            ? `${pages}; nothing new to fill in.${addressChoice}${photoNote}`
            : `${pages}. Filled ${found.join(", ")}. Check them before saving.${addressChoice}${photoNote}`,
      });
    });
  }

  const photoSection = (
    <div className="space-y-3" data-testid="photo-field">
      <p className="text-label-lg font-semibold">Photo</p>
      {photo ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          {/* eslint-disable-next-line @next/next/no-img-element -- local data or blob preview, never a remote URL */}
          <img
            src={photo.previewUrl}
            alt={
              photo.source === "website" ? "Photo found on their website" : "The photo you chose"
            }
            className="aspect-[4/3] w-full rounded-card border border-border-hairline object-cover sm:w-48"
          />
          <div className="min-w-0 space-y-3">
            <p className="text-body-md text-ink-muted">
              {photo.source === "website"
                ? `From their website. It is saved with this record when you press ${submitLabel}. Use it only if you're happy to keep a copy for your planning.`
                : `Your photo is saved with this record when you press ${submitLabel}.`}
              {keepsSavedPhoto && " It replaces the current photo."}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={discardChosenPhoto}>
              {photo.source === "website"
                ? "Don't use this photo"
                : keepsSavedPhoto
                  ? "Keep the current photo"
                  : "Remove photo"}
            </Button>
          </div>
        </div>
      ) : keepsSavedPhoto ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          {savedPhoto?.url ? (
            // Authenticated route streams the private image with the viewer's cookies.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={savedPhoto.url}
              alt="The current photo"
              className="aspect-[4/3] w-full rounded-card border border-border-hairline object-cover sm:w-48"
            />
          ) : (
            <p className="text-body-md text-ink-muted">
              A photo is saved. Previews are turned off on this server.
            </p>
          )}
          <div className="min-w-0 space-y-3">
            <p className="text-body-md text-ink-muted">The current photo.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setRemoveSaved(true);
                setPhotoError(null);
              }}
            >
              Remove photo
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-body-md text-ink-muted">
            {removeSaved
              ? "The current photo is removed when you save."
              : declinedWebsitePhoto
                ? "No photo. The website photo won't be used."
                : "Optional. Fill from their website to bring in a photo, or upload your own."}
          </p>
          {removeSaved && (
            <Button type="button" variant="quiet" size="sm" onClick={() => setRemoveSaved(false)}>
              Undo
            </Button>
          )}
        </div>
      )}
      <TextField
        ref={photoInputRef}
        label={photo || keepsSavedPhoto ? "Upload a different photo" : "Upload a photo"}
        type="file"
        accept={IMAGE_MIME_TYPES.join(",")}
        hint="JPEG, PNG or WebP up to 5 MB. Choose a photo you have permission to use."
        onChange={(e) => choosePhotoFile(e.target.files?.[0])}
        error={photoError ?? errors.photo}
      />
    </div>
  );

  return (
    <form
      ref={formRef}
      action={submit}
      className="space-y-5"
      noValidate
      aria-busy={looking || undefined}
    >
      <input type="hidden" name="kind" value={kind} />
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}

      <Section legend="Fill in from their website">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <TextField
            className="min-w-0 flex-1"
            label="Page to read"
            name="sourceUrl"
            value={websiteText}
            onChange={(e) => setWebsiteText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && lookupWorkspaceId) {
                e.preventDefault();
                if (websiteText.trim() !== "" && !looking) runLookup();
              }
            }}
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://their-site.com"
            maxLength={2000}
            error={errors.sourceUrl}
          />
          {lookupWorkspaceId && (
            <Button
              type="button"
              variant="secondary"
              className="shrink-0"
              disabled={looking || websiteText.trim() === ""}
              onClick={runLookup}
            >
              {looking && (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              )}
              {looking ? "Reading their site…" : "Fill from website"}
            </Button>
          )}
        </div>
        <input type="hidden" name="sourceCheckedOn" value={checkedOn} />
        <div aria-live="polite" className="-mt-2 space-y-1 text-body-sm">
          {looking ? (
            <p className="text-ink-muted" data-testid="lookup-progress">
              Reading their page and a few key pages of their site…
            </p>
          ) : lookupNote ? (
            <p
              role={lookupNote.tone === "error" ? "alert" : undefined}
              className={lookupNote.tone === "error" ? "text-danger" : "text-action-secondary"}
            >
              {lookupNote.text}
            </p>
          ) : (
            <p className="text-ink-muted">
              {lookupWorkspaceId
                ? "Optional. Their site or a listing; we fill only empty fields."
                : `Optional. The page you found this ${noun} on.`}
            </p>
          )}
          <p className="text-ink-muted" data-testid="last-checked">
            {checkedOn ? `Last checked ${shortDate(checkedOn)}.` : "Not checked yet."}
          </p>
        </div>
      </Section>

      <Section legend="The basics">
        {photoSection}
        <TextField
          label="Name"
          name="name"
          required
          maxLength={160}
          autoComplete="off"
          placeholder={kind === "venue" ? "e.g. Garden House" : "e.g. Lantern Photography"}
          defaultValue={v("name")}
          error={errors.name}
        />
        {kind === "vendor" ? (
          <SelectField
            label="What do they do?"
            name="category"
            required
            defaultValue={v("category")}
            error={errors.category}
          >
            <option value="">Choose one</option>
            {VENDOR_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </SelectField>
        ) : (
          <>
            <TextField
              label="Category"
              name="venueCategory"
              hint="Optional. Your own grouping, such as Ceremony, Reception or Welcome dinner."
              defaultValue={v("venueCategory")}
              list={venueCategories.length > 0 ? categoryListId : undefined}
              maxLength={MAX_CATEGORY_LENGTH}
              autoComplete="off"
              error={errors.venueCategory}
            />
            {venueCategories.length > 0 && (
              <datalist id={categoryListId}>
                {venueCategories.map((label) => (
                  <option key={label} value={label} />
                ))}
              </datalist>
            )}
          </>
        )}
      </Section>

      <Accordion
        title="Where it is"
        summary={saved.place}
        open={open.place}
        onToggle={toggle("place")}
      >
        <PlaceFields
          workspaceId={hidden.workspaceId}
          defaults={defaults.place}
          errors={errors}
          regions={regions}
          saved={savedPlace}
          handleRef={placeRef}
          framed={false}
        />
      </Accordion>

      {kind === "venue" && (
        <Accordion
          title="Guests and availability"
          summary={saved.guests}
          open={open.guests}
          onToggle={toggle("guests")}
        >
          <TextField
            label="Max guests"
            hint="Optional. The most guests the venue says it can host."
            name="maxGuests"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={v("maxGuests")}
            error={errors.maxGuests}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label="Seated capacity"
              hint="Optional. Used to check your guest count."
              name="seatedCapacity"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={v("seatedCapacity")}
              error={errors.seatedCapacity}
            />
            <TextField
              label="Ceremony capacity"
              hint="Optional."
              name="ceremonyCapacity"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={v("ceremonyCapacity")}
              error={errors.ceremonyCapacity}
            />
          </div>
          <SelectField
            label="Availability"
            hint="What the venue told you about your dates."
            name="availability"
            defaultValue={v("availability")}
            error={errors.availability}
          >
            <option value="">Not checked yet</option>
            {AVAILABILITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Availability note"
            hint="Optional. For example “Saturdays in June 2027 open, hold until Jan 5”."
            name="availabilityNote"
            maxLength={300}
            autoComplete="off"
            defaultValue={v("availabilityNote")}
            error={errors.availabilityNote}
          />
        </Accordion>
      )}

      <Accordion
        title="Price you were quoted"
        summary={saved.price}
        open={open.price}
        onToggle={toggle("price")}
      >
        <p className="text-body-sm text-ink-muted">
          Leave this blank if you don&apos;t have a number yet; a blank price is shown as unknown,
          never as zero. Amounts are in {currency}.
        </p>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Amount"
            name="price"
            inputMode="decimal"
            autoComplete="off"
            placeholder="e.g. 8500"
            defaultValue={v("price")}
            error={errors.price}
          />
          <SelectField
            label="How is that priced?"
            name="priceBasis"
            defaultValue={v("priceBasis")}
            error={errors.priceBasis}
          >
            <option value="">Choose one</option>
            {PRICE_BASES.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </SelectField>
        </div>
        <RichNoteField
          editorRef={pricingRef}
          label="Pricing note"
          hint="Optional. For example “From $8,500, plus 22% service”."
          name="pricingDisplay"
          maxLength={200}
          defaultValue={v("pricingDisplay")}
          error={errors.pricingDisplay}
        />
      </Accordion>

      <Accordion
        title="Contact"
        summary={saved.contact}
        open={open.contact}
        onToggle={toggle("contact")}
      >
        <TextField
          label="Website"
          hint={`Optional. The ${noun}'s own website.`}
          name="contactWebsite"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://"
          maxLength={2000}
          defaultValue={v("contactWebsite")}
          error={errors.contactWebsite}
        />
        <TextField
          label="General email"
          hint={`Optional. The ${noun}'s main inbox, often on their website.`}
          name="generalEmail"
          type="email"
          inputMode="email"
          autoComplete="off"
          maxLength={254}
          defaultValue={v("generalEmail")}
          error={errors.generalEmail}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Contact name"
            hint="Optional. The person you deal with."
            name="contactName"
            autoComplete="off"
            maxLength={120}
            defaultValue={v("contactName")}
            error={errors.contactName}
          />
          <TextField
            label="Contact email"
            hint="Optional."
            name="contactEmail"
            type="email"
            inputMode="email"
            autoComplete="off"
            maxLength={254}
            defaultValue={v("contactEmail")}
            error={errors.contactEmail}
          />
        </div>
      </Accordion>

      <Accordion title="Notes" summary={saved.notes} open={open.notes} onToggle={toggle("notes")}>
        <RichNoteField
          editorRef={notesRef}
          label="Your notes"
          hint="Optional. Anything worth remembering about them."
          name="notes"
          defaultValue={v("notes")}
          error={errors.notes}
        />
      </Accordion>

      <div aria-live="polite" className="min-h-6">
        {state.status === "error" && (
          <p role="alert" className="text-body-md text-danger">
            {state.message}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending} className="w-full sm:w-auto">
          {pending ? pendingLabel : submitLabel}
        </Button>
        {remove && (
          <RemoveRecordButton
            action={remove.action}
            label={`Remove ${noun}`}
            confirmText={`Remove ${v("name") || `this ${noun}`} from your list?`}
          />
        )}
      </div>
    </form>
  );
}
