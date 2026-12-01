import { createFileRoute } from "@tanstack/react-router";
import { PageShell } from "@/components/page-shell";
import { CollectionCard } from "@/components/card-tile";
import { visibleCollections } from "@/lib/store-data";
import { SITE } from "@/lib/seo";

export const Route = createFileRoute("/colecoes/")({
  component: Colecoes,
  head: () => ({
    meta: [
      { title: `Coleções | ${SITE.NAME}` },
      {
        name: "description",
        content:
          "Catálogo completo de decks proxy full art temáticos. Cada coleção com identidade visual própria e acabamento premium.",
      },
      { property: "og:title", content: "Coleções" },
      {
        property: "og:description",
        content: "Catálogo completo de decks proxy full art temáticos.",
      },
      { property: "og:image", content: SITE.IMAGE },
      { property: "og:url", content: `${SITE.URL}/colecoes` },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Coleções" },
      {
        name: "twitter:description",
        content: "Catálogo completo de decks proxy full art temáticos.",
      },
      { name: "twitter:image", content: SITE.IMAGE },
    ],
    links: [{ rel: "canonical", href: `${SITE.URL}/colecoes` }],
  }),
});

function Colecoes() {
  return (
    <PageShell>
      <div className="mx-auto max-w-7xl px-5 py-16">
        <p className="text-xs uppercase tracking-[0.3em] text-gold">Catálogo</p>
        <h1 className="mt-3 text-4xl sm:text-5xl">Coleções</h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
          Cada coleção é desenvolvida artesanalmente com identidade visual própria, moldura autoral
          e acabamento premium.
        </p>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {visibleCollections.map((c) => (
            <CollectionCard key={c.slug} collection={c} />
          ))}
        </div>
      </div>
    </PageShell>
  );
}
