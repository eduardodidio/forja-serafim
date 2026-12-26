import {
  Swords,
  Palette,
  Layers,
  PenTool,
  Package,
  Gem,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/whatsapp-icon";
import { pricingProducts, pricingExtras, pricingNotes, whatsappLink } from "@/lib/store-data";
import { useReveal } from "@/hooks/useReveal";

const iconMap: Record<string, LucideIcon> = {
  Swords,
  Palette,
  Layers,
  PenTool,
  Package,
  Gem,
  Sparkles,
};

function Reveal({
  direction = "up" as "up" | "left" | "right",
  delay = 0,
  children,
  className = "",
}: {
  direction?: "up" | "left" | "right";
  delay?: number;
  children: React.ReactNode;
  className?: string;
}) {
  const { ref, style } = useReveal(direction, delay);
  return (
    <div ref={ref} style={style} className={className}>
      {children}
    </div>
  );
}

function formatPrice(price: number, unit: string, startsAt?: boolean): string {
  const formatted = price % 1 === 0 ? `R$ ${price}` : `R$ ${price.toFixed(2).replace(".", ",")}`;
  const prefix = startsAt ? "a partir de " : "";
  const suffix = unit !== "deck" ? `/${unit}` : "";
  return `${prefix}${formatted}${suffix}`;
}

export function PricingSection() {
  const visible = pricingProducts.filter((p) => p.visible).sort((a, b) => a.order - b.order);

  if (visible.length === 0) return null;

  return (
    <section id="valores" className="mx-auto max-w-7xl px-5 py-16">
      <div className="text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-gold">Valores</p>
        <h2 className="mt-3 text-3xl sm:text-4xl">Invista no seu deck</h2>
        <p className="mt-3 max-w-2xl mx-auto text-sm leading-relaxed text-muted-foreground">
          Seu universo. Suas cartas. Sua historia.
        </p>
        <p className="mt-2 max-w-2xl mx-auto text-sm leading-relaxed text-muted-foreground">
          Transformamos seus universos favoritos em cartas personalizadas de Magic: The Gathering,
          unindo identidade visual tematica, artes cinematograficas e acabamento premium.
        </p>
      </div>

      <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((product, i) => {
          const Icon = iconMap[product.icon] || Sparkles;
          return (
            <Reveal key={product.id} delay={i * 120}>
              <div
                className={`surface-card relative flex h-full flex-col p-6 ${
                  product.highlight ? "ring-1 ring-gold/40" : ""
                }`}
              >
                {product.highlight && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gold px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary-foreground">
                    Popular
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <Icon className="size-5 text-gold" />
                  {product.cardCount && (
                    <span className="rounded-full bg-gold/10 px-2 py-0.5 text-[10px] uppercase tracking-wider text-gold">
                      {product.cardCount}
                    </span>
                  )}
                </div>
                <p className="mt-4 font-display text-base">{product.label}</p>
                <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted-foreground">
                  {product.subtitle}
                </p>
                <div className="mt-5 border-t border-border/50 pt-4">
                  <p className="text-2xl font-display">
                    {formatPrice(product.standardPrice, product.unit, product.startsAt)}
                  </p>
                  <p className="text-xs text-muted-foreground">Padrao</p>
                  {product.foilPrice !== null && (
                    <div className="mt-2">
                      <p className="text-lg font-display text-gold">
                        {formatPrice(product.foilPrice, product.unit, product.startsAt)}
                      </p>
                      <p className="text-xs text-muted-foreground">Foil holografico</p>
                    </div>
                  )}
                </div>
              </div>
            </Reveal>
          );
        })}
      </div>

      {/* Acabamentos Opcionais */}
      {pricingExtras.length > 0 && (
        <div className="mt-14">
          <h3 className="text-center text-xl font-display sm:text-2xl">Acabamentos Opcionais</h3>
          <div className="mt-8 grid gap-6 sm:grid-cols-2">
            {pricingExtras.map((extra, i) => {
              const Icon = iconMap[extra.icon] || Gem;
              return (
                <Reveal key={extra.id} delay={i * 120}>
                  <div className="surface-card flex h-full flex-col p-6">
                    <div className="flex items-center gap-2">
                      <Icon className="size-5 text-gold" />
                      <p className="font-display text-base">{extra.label}</p>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      {extra.description}
                    </p>
                    <div className="mt-4 border-t border-border/50 pt-4 space-y-1.5">
                      {extra.prices.map((p, j) => (
                        <div key={j} className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">{p.label}</span>
                          <span className="font-display text-gold">
                            + R$ {p.price}
                            {p.unit ? `/${p.unit}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      )}

      {/* Notes */}
      {pricingNotes.length > 0 && (
        <div className="mt-10 mx-auto max-w-3xl">
          <h3 className="mb-4 text-center text-sm font-display uppercase tracking-wider text-gold/70">
            Informacoes Importantes
          </h3>
          <ul className="space-y-1.5">
            {pricingNotes.map((note, i) => (
              <li key={i} className="flex gap-2 text-xs text-muted-foreground/70">
                <span className="text-gold/50">•</span>
                {note}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* CTA */}
      <div className="mt-10 text-center">
        <a
          href={whatsappLink("Ola! Vi os valores no site e gostaria de fazer um pedido.")}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-7 py-3.5 text-sm font-medium transition-colors hover:border-gold/60 hover:text-gold"
        >
          <WhatsAppIcon className="size-4 text-[#25D366]" /> Faca seu pedido
        </a>
      </div>
    </section>
  );
}
