"use client";

import { useImperativeHandle, useState, useTransition, type Ref } from "react";
import { SearchSelect, type SearchOption } from "@/components/ui/search-select";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import {
  reviewReasonText,
  type PlaceFields as Place,
  type ReviewReason,
} from "@/domain/places/address";
import { COUNTRIES } from "@/domain/places/countries";
import type { Region } from "@/domain/places/regions";
import type { AddressOption, ImportedAddress } from "@/domain/places/import";
import { NO_REGION, type PlaceField } from "@/domain/places/input";
import type { ImportStatus } from "@/domain/places/resolve";
import { subdivisionLabel, subdivisionScheme } from "@/domain/places/subdivisions";
import { createRegionFromPicker } from "@/server/places/region-actions";

export type PlaceDefaults = Record<
  "street" | "locality" | "subdivision" | "postalCode" | "country" | "region",
  string
>;

export const EMPTY_PLACE_DEFAULTS: PlaceDefaults = {
  street: "",
  locality: "",
  subdivision: "",
  postalCode: "",
  country: "",
  region: NO_REGION,
};

/** What is already saved, to explain the fields; absent on Add. */
export type SavedPlaceInfo = {
  /** An older free-text location with no fields behind it yet. */
  legacyText: string | null;
  reviewReason: ReviewReason | null;
};

export type PlaceFieldsHandle = {
  /** True while the member has typed nothing in the address fields. */
  isEmpty: () => boolean;
  /** Offers a page lookup's address: fills it, or shows the choice. Returns a label. */
  offer: (address: ImportedAddress, sourceUrl: string) => string | null;
};

type Provenance = {
  origin: "manual" | "website";
  original: string;
  sourceUrl: string;
  importStatus: ImportStatus | "";
};

const NO_PROVENANCE: Provenance = {
  origin: "manual",
  original: "",
  sourceUrl: "",
  importStatus: "",
};

/** Lists this short stay native selects: search adds a step and, on phones, a keyboard. */
const SEARCH_FROM = 9;

const COUNTRY_OPTIONS: SearchOption[] = [
  { value: "", label: "Not set" },
  ...COUNTRIES.map((c) => ({ value: c.code, label: c.name, keywords: c.code })),
];

/**
 * Where a venue or vendor is, and the couple's own region for it (ADR-043). Every field is
 * optional. The region is only ever chosen by hand; the address fields are controlled so a
 * website lookup can fill them.
 */
export function PlaceFields({
  workspaceId,
  defaults,
  errors,
  regions,
  saved,
  handleRef,
  framed = true,
}: {
  workspaceId: string | undefined;
  defaults: PlaceDefaults;
  errors: Partial<Record<PlaceField, string>>;
  regions: readonly Region[];
  saved?: SavedPlaceInfo | undefined;
  handleRef?: Ref<PlaceFieldsHandle>;
  /** False when a surrounding section already names and frames "Where it is". */
  framed?: boolean;
}) {
  const [values, setValues] = useState(defaults);
  const [provenance, setProvenance] = useState<Provenance>(NO_PROVENANCE);
  const [choices, setChoices] = useState<AddressOption[]>([]);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [created, setCreated] = useState<Region[]>([]);
  const [createNote, setCreateNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [creating, startCreate] = useTransition();

  const scheme = subdivisionScheme(values.country);
  const country = values.country;
  const allRegions = [...created, ...regions.filter((r) => !created.some((c) => c.id === r.id))];
  const regionOptions: SearchOption[] = [
    { value: NO_REGION, label: "No region" },
    ...allRegions
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }))
      .map((r) => ({ value: r.id, label: r.name })),
  ];
  const needsConfirm =
    (saved?.reviewReason ?? null) !== null ||
    (provenance.origin === "website" &&
      provenance.importStatus !== "" &&
      provenance.importStatus !== "clear");

  function fill(f: Place) {
    setValues((v) => ({
      ...v,
      street: f.street ?? "",
      locality: f.locality ?? "",
      postalCode: f.postalCode ?? "",
      country: f.countryCode ?? "",
      subdivision: f.subdivisionCode ?? "",
    }));
  }

  /** The member typed in an address field: the address is theirs now, page text stays beside it. */
  function edit(key: keyof PlaceDefaults, value: string) {
    setValues((v) => {
      const next = { ...v, [key]: value };
      // A new country empties a subdivision from the old one.
      if (key === "country" && v.subdivision && !v.subdivision.startsWith(`${value}-`))
        next.subdivision = "";
      return next;
    });
    if (key !== "region" && provenance.origin === "website")
      setProvenance((p) => ({ ...p, origin: "manual" }));
  }

  function createRegion(name: string) {
    // One at a time; the picker stays usable (and focused) while it runs.
    if (!workspaceId || creating) return;
    setCreateNote(null);
    startCreate(async () => {
      const result = await createRegionFromPicker({ workspaceId, name });
      if (result.status === "error") {
        setCreateNote({ tone: "error", text: result.message });
        return;
      }
      setCreated((c) => [result.region, ...c]);
      setValues((v) => ({ ...v, region: result.region.id }));
      setCreateNote({
        tone: "ok",
        text: `Created the region “${result.region.name}”. Rename or remove regions in Settings › Regions.`,
      });
    });
  }

  useImperativeHandle(handleRef, () => ({
    isEmpty: () =>
      [values.street, values.locality, values.postalCode, values.country, values.subdivision].every(
        (v) => v.trim() === "",
      ),
    offer: (address, sourceUrl) => {
      if (address.status === "none") return null;
      setProvenance({
        origin: "website",
        original: address.original ?? "",
        sourceUrl,
        importStatus: address.status,
      });
      setImportNote(address.note);
      if (address.fields) fill(address.fields);
      setChoices(address.fields && address.status === "clear" ? [] : address.options);
      return address.status === "clear"
        ? "Address"
        : address.fields
          ? "Address (please check it)"
          : null;
    },
  }));

  function choose(option: AddressOption) {
    fill(option.fields);
    setProvenance((p) => ({
      ...p,
      origin: "website",
      original: option.text,
      importStatus: "clear",
    }));
    setChoices([]);
    setImportNote("Address filled from the one you chose. Check it before saving.");
  }

  const Frame = framed ? "fieldset" : "div";
  return (
    <Frame
      className={framed ? "space-y-5 rounded-card border border-border-hairline p-4" : "space-y-5"}
    >
      {framed && <legend className="px-1 text-label-lg font-semibold">Where it is</legend>}
      <input type="hidden" name="addressOrigin" value={provenance.origin} />
      <input type="hidden" name="addressOriginal" value={provenance.original} />
      <input type="hidden" name="addressSourceUrl" value={provenance.sourceUrl} />
      <input type="hidden" name="addressImportStatus" value={provenance.importStatus} />
      {saved?.legacyText && (
        <div className="space-y-2" data-testid="legacy-location">
          <p className="text-body-md text-ink-muted">
            Saved as written: “{saved.legacyText}”. Fill in the fields below to place it; the text
            stays until you do.
          </p>
          <label className="flex min-h-11 items-start gap-3 text-body-md">
            <input
              type="checkbox"
              name="clearLegacyLocation"
              value="1"
              className="mt-1 size-5 shrink-0 accent-action-secondary"
            />
            <span>Remove this old location text</span>
          </label>
        </div>
      )}
      {(importNote || saved?.reviewReason) && (
        <p className="text-body-md text-ink" role="status" data-testid="place-note">
          {importNote ?? (saved?.reviewReason ? reviewReasonText(saved.reviewReason) : null)}
        </p>
      )}
      {choices.length > 0 && (
        <fieldset className="space-y-2" data-testid="address-choices">
          <legend className="text-label-lg font-semibold">
            Which address is where events happen?
          </legend>
          <ul className="space-y-2">
            {choices.map((option) => (
              <li key={option.text}>
                <button
                  type="button"
                  className="min-h-11 w-full rounded-control border border-border-control px-4 py-2 text-left text-body-md hover:bg-surface-sunken focus-visible:border-focus"
                  onClick={() => choose(option)}
                >
                  {option.text}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-body-sm text-ink-muted">
            Or leave them and fill in the fields yourself.
          </p>
        </fieldset>
      )}
      <TextField
        label="Street address"
        hint="Optional. You can paste a whole address here."
        name="street"
        maxLength={200}
        autoComplete="off"
        value={values.street}
        onChange={(e) => edit("street", e.target.value)}
        error={errors.street}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label="City or town"
          hint="Optional. A village or smaller community is fine."
          name="locality"
          maxLength={120}
          autoComplete="off"
          value={values.locality}
          onChange={(e) => edit("locality", e.target.value)}
          error={errors.locality}
        />
        <TextField
          label="Postal code"
          hint="Optional."
          name="postalCode"
          maxLength={20}
          autoComplete="off"
          value={values.postalCode}
          onChange={(e) => edit("postalCode", e.target.value)}
          error={errors.postalCode}
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <SearchSelect
          label="Country"
          hint="Optional."
          name="country"
          options={COUNTRY_OPTIONS}
          value={values.country}
          onChange={(v) => edit("country", v)}
          placeholder="Not set"
          searchPlaceholder="Type a country…"
          error={errors.country}
        />
        {scheme && scheme.subdivisions.length >= SEARCH_FROM ? (
          <SearchSelect
            key={country}
            label={scheme.label}
            hint="Optional."
            name="subdivision"
            options={[
              { value: "", label: "Not set" },
              ...scheme.subdivisions.map((s) => ({
                value: s.code,
                label: s.name,
                keywords: [s.code.slice(3), ...(s.aliases ?? [])].join(" "),
              })),
            ]}
            value={values.subdivision}
            onChange={(v) => edit("subdivision", v)}
            placeholder="Not set"
            searchPlaceholder={`Type a ${scheme.label.toLowerCase()}…`}
            error={errors.subdivision}
          />
        ) : scheme ? (
          <SelectField
            label={scheme.label}
            hint="Optional."
            name="subdivision"
            value={values.subdivision}
            onChange={(e) => edit("subdivision", e.target.value)}
            error={errors.subdivision}
          >
            <option value="">Not set</option>
            {scheme.subdivisions.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <div className="space-y-1.5">
            <p className="text-label-lg font-semibold text-ink">{subdivisionLabel(country)}</p>
            <p className="text-body-sm italic text-ink-muted">
              {country
                ? "Not needed here: the city and country are enough."
                : "Choose a country first, if you know it."}
            </p>
            <input type="hidden" name="subdivision" value="" />
          </div>
        )}
      </div>
      <SearchSelect
        label="Region"
        hint="Optional. Your own grouping, such as “Wine country”. Choose one or create one."
        name="region"
        options={regionOptions}
        value={values.region}
        onChange={(v) => edit("region", v)}
        placeholder="No region"
        searchPlaceholder="Search or create a region…"
        error={errors.region}
        onCreate={workspaceId ? createRegion : undefined}
        createLabel={(q) => `Create region “${q}”`}
      />
      <div aria-live="polite" className="empty:hidden">
        {creating && <p className="text-body-md text-ink-muted">Creating…</p>}
        {createNote && (
          <p
            role={createNote.tone === "error" ? "alert" : undefined}
            className={
              createNote.tone === "error"
                ? "text-body-md text-danger"
                : "text-body-md text-action-secondary"
            }
          >
            {createNote.text}
          </p>
        )}
      </div>
      {needsConfirm && (
        <label className="flex min-h-11 items-start gap-3 text-body-md">
          <input
            type="checkbox"
            name="addressConfirmed"
            value="1"
            className="mt-1 size-5 shrink-0 accent-action-secondary"
          />
          <span>This is right: it is where events happen.</span>
        </label>
      )}
    </Frame>
  );
}
