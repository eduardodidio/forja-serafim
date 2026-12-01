import { Brush, HeartHandshake, Printer, ShieldCheck } from "lucide-react";
import { useReveal } from "@/hooks/useReveal";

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

const values = [
  {
    icon: ShieldCheck,
    t: "Qualidade",
    d: "Revisão de cor e nitidez em cada carta antes do envio.",
  },
  {
    icon: Brush,
    t: "Criatividade",
    d: "Composições autorais inspiradas em universos que amamos.",
  },
  {
    icon: Printer,
    t: "Impressão Premium",
    d: "Papel de alta gramatura, acabamento fosco ou foil.",
  },
  {
    icon: HeartHandshake,
    t: "Atendimento Personalizado",
    d: "Acompanhamento direto do início ao envio.",
  },
];

export function SobreSection() {
  return (
    <section id="sobre" className="mx-auto max-w-7xl px-5 py-16">
      <div className="max-w-3xl">
        <p className="text-xs uppercase tracking-[0.3em] text-gold">Nossa história</p>
        <h2 className="mt-3 text-3xl sm:text-4xl">Sobre</h2>

        <p className="mt-8 font-display text-xl leading-relaxed text-gradient-gold">
          A Forja Serafim nasceu da paixão por Magic: The Gathering e pelo desejo de transformar
          cada deck em uma obra de arte única.
        </p>

        <div className="mt-8 space-y-5 text-sm leading-relaxed text-muted-foreground">
          <p>
            Tudo começou em mesas de Commander, entre amigos, quando percebemos que um deck conta
            uma história — e que essa história merece uma identidade visual à altura. Passamos a
            desenhar cartas inspiradas nos universos que moldaram nossa imaginação: a noite eterna
            de Castlevania, as armaduras douradas do Zodíaco, os cristais de Final Fantasy e muito
            mais.
          </p>
          <p>
            Hoje cada arte passa por composição manual, tratamento de cor e diagramação própria
            antes de ir para a impressão premium. Nada é automático: da moldura ao tipo de papel,
            tudo é escolhido para que a carta pareça uma peça de coleção nas suas mãos.
          </p>
        </div>
      </div>

      <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {values.map(({ icon: Icon, t, d }, i) => (
          <Reveal key={t} delay={i * 100}>
            <div className="surface-card p-6 h-full">
              <Icon className="size-5 text-gold" />
              <p className="mt-4 font-display text-base">{t}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
