import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { publicationState, publicPath, suggestSlug } from "@/domain/website/site";
import { GUEST_THEME_LABELS } from "@/domain/display/theme";
import {
  GuestThemeForm,
  PublishForm,
  SiteForm,
  UnpublishForm,
} from "@/features/website/website-forms";
import { loadGuestTheme } from "@/server/theme/guest-theme";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventData } from "@/server/events/queries";
import { loadSite } from "@/server/website/queries";
import { lodgingEnabled } from "@/server/lodging/flag";
import { loadLodgingHotels } from "@/server/lodging/queries";
import { emptyDraft } from "@/domain/website/site";

export const metadata: Metadata = { title: "Guest website" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

const STATE_LABEL = {
  draft: ["Draft, not public", "pending"],
  published: ["Published", "confirmed"],
  "published-with-changes": ["Published, with unpublished changes", "pending"],
  unpublished: ["Unpublished, not public", "neutral"],
} as const;

export default async function WebsitePage({ params }: { params: Promise<{ w: string }> }) {
  const access = await requireWorkspace((await params).w);
  const wid = access.wedding.id;
  const base = `/app/${wid}`;

  if (!hasCapability(access, "plan.edit") || !hasCapability(access, "guests.manage")) {
    return (
      <div className="max-w-3xl space-y-4">
        <h1 className="font-serif text-headline-mobile wrap-anywhere md:text-headline-lg">
          Guest website
        </h1>
        <Card>
          <p className="text-body-md">
            The guest website is managed by the workspace owner and partner, and by planners they
            have given both Guests and Plan access. You can ask them to share the link once it is
            published.
          </p>
        </Card>
      </div>
    );
  }

  const withLodging = lodgingEnabled();
  const [site, eventData, lodging, guestTheme] = await Promise.all([
    loadSite(wid),
    loadEventData(wid),
    withLodging ? loadLodgingHotels(wid) : Promise.resolve(null),
    loadGuestTheme(wid),
  ]);
  const shownHotels = lodging?.hotels.filter((h) => h.showToGuests && !h.archived).length ?? 0;
  // Hotels are copied when publishing; later edits in Lodging need a new publish to appear.
  const hotelsStale =
    lodging !== null &&
    site?.published === true &&
    site.draft.hotels === true &&
    site.publishedAt !== null &&
    lodging.lastChangedAt !== null &&
    lodging.lastChangedAt > site.publishedAt;
  const events = eventData.events.map((e) => ({
    id: e.id,
    name: e.name,
    kind: e.kind,
    localDate: e.localDate,
  }));
  const draft = site?.draft ?? emptyDraft(access.wedding.name);
  const state = site
    ? publicationState({
        published: site.published,
        everPublished: site.slug !== null,
        draftRev: site.draftRev,
        publishedDraftRev: site.publishedDraftRev,
      })
    : "draft";
  // A blank website date is a deliberate choice to hide it, so only a different date is flagged.
  const dateDiffers =
    draft.date !== undefined && access.wedding.date !== null && draft.date !== access.wedding.date;
  const [label, tone] = STATE_LABEL[state];
  const version = site?.version ?? 0;

  return (
    <div className="max-w-3xl space-y-8">
      <header className="workspace-page-summary space-y-2">
        <h1 className="font-serif text-headline-mobile wrap-anywhere md:text-headline-lg">
          Guest website
        </h1>
        <p className="text-body-lg text-ink-muted">
          A simple page for your guests. It stays private until you publish it, and it only ever
          shows what you write here.
        </p>
        <p className="flex flex-wrap items-center gap-3" aria-live="polite">
          <Badge tone={tone}>{label}</Badge>
          {site?.published && site.slug && (
            <Link
              href={publicPath(site.slug)}
              className={`${link} inline-flex min-h-11 items-center`}
            >
              Open public page
            </Link>
          )}
        </p>
      </header>

      <Card as="section" aria-labelledby="site-edit" className="space-y-4">
        <CardTitle id="site-edit">Write the page</CardTitle>
        {dateDiffers && (
          <p role="status" className="text-body-md">
            The date on this page differs from the one in{" "}
            <Link href={`${base}/settings/event`} className={link}>
              Wedding details
            </Link>
            . Update it here if guests should see the new date.
          </p>
        )}
        {hotelsStale && (
          <p role="status" className="text-body-md">
            Hotel details changed in Lodging since you last published. Publish again to update the
            public page.
          </p>
        )}
        <SiteForm
          workspaceId={wid}
          version={version}
          draft={draft}
          events={events}
          lodging={lodging ? { shown: shownHotels } : null}
        />
      </Card>

      <Card as="section" aria-labelledby="site-theme" className="space-y-4">
        <div className="space-y-1">
          <CardTitle id="site-theme">Appearance for guests</CardTitle>
          <p className="text-body-md text-ink-muted">
            How your website and RSVP links look to guests. This applies straight away, without
            publishing again, and doesn&apos;t change how the app looks to you.
          </p>
        </div>
        {hasCapability(access, "site.publish") ? (
          <GuestThemeForm workspaceId={wid} theme={guestTheme} />
        ) : (
          <p className="text-body-md" data-testid="guest-theme-reserved">
            Guest pages are shown in: <strong>{GUEST_THEME_LABELS[guestTheme]}</strong>. Only the
            owner and partner can change this.
          </p>
        )}
      </Card>

      {site ? (
        <>
          <Card as="section" aria-labelledby="site-preview" className="space-y-3">
            <CardTitle id="site-preview">Preview</CardTitle>
            <p className="text-body-md text-ink-muted">
              See the saved draft exactly as guests would, including events shared with invited
              guests only. Only signed-in owners and partners can open the preview.
            </p>
            <Link
              href={`${base}/website/preview`}
              className={`${link} inline-flex min-h-11 items-center`}
            >
              Preview the saved draft
            </Link>
          </Card>

          <Card as="section" aria-labelledby="site-publish" className="space-y-4">
            <CardTitle id="site-publish">{site.published ? "Publication" : "Publish"}</CardTitle>
            {state === "published-with-changes" && (
              <p className="text-body-md">
                Your public page still shows the version you last published. Publish again to share
                your latest saved draft.
              </p>
            )}
            {hasCapability(access, "site.publish") ? (
              <PublishForm
                workspaceId={wid}
                version={version}
                suggestedSlug={suggestSlug(draft.title)}
                currentSlug={site.slug}
                republish={site.published}
              />
            ) : (
              <p className="text-body-md text-ink-muted" data-testid="publish-reserved">
                Only the owner and partner can publish the website. Save your draft and ask them to
                publish it.
              </p>
            )}
            {site.published && <UnpublishForm workspaceId={wid} version={version} />}
          </Card>
        </>
      ) : (
        <Card>
          <p className="text-body-md">
            Save your first draft to unlock the preview and publishing.
          </p>
        </Card>
      )}
    </div>
  );
}
