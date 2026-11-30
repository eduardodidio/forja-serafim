import { useState, useEffect, useCallback, useRef } from "react";
import { Quote, User } from "lucide-react";
import type { Testimonial } from "@/lib/store-data";

/* ------------------------------------------------------------------ */
/*  Hook: responsive items per page                                    */
/* ------------------------------------------------------------------ */

function useItemsPerPage() {
  const [items, setItems] = useState(3);
  useEffect(() => {
    const update = () => {
      if (window.innerWidth < 640) setItems(1);
      else if (window.innerWidth < 1024) setItems(2);
      else setItems(3);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return items;
}

/* ------------------------------------------------------------------ */
/*  Helper: format date as "nov. 2026"                                 */
/* ------------------------------------------------------------------ */

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("pt-BR", {
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------------ */
/*  Helper: check if name is anonymous                                 */
/* ------------------------------------------------------------------ */

function isAnonymous(name: string): boolean {
  if (!name) return true;
  const lower = name.trim().toLowerCase();
  return lower === "anonimo" || lower === "anônimo" || lower === "";
}

/* ------------------------------------------------------------------ */
/*  Testimonial Card                                                   */
/* ------------------------------------------------------------------ */

function TestimonialCard({ t }: { t: Testimonial }) {
  const anonymous = isAnonymous(t.name);
  const initial = anonymous ? null : t.name.charAt(0).toUpperCase();
  const displayName = anonymous ? "Cliente" : t.name;
  const dateStr = t.createdAt ? formatDate(t.createdAt) : "";

  return (
    <div className="surface-card flex h-full flex-col p-7">
      <Quote className="size-5 shrink-0 text-gold/40" />
      <p className="mt-4 flex-1 text-sm italic leading-relaxed text-muted-foreground">
        &ldquo;{t.text}&rdquo;
      </p>
      <div className="mt-5 flex items-center gap-3 border-t border-border/50 pt-4">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gold/10 font-display text-sm text-gold">
          {initial ?? <User className="size-4" />}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{displayName}</p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {t.deck && <span className="truncate text-xs text-muted-foreground">{t.deck}</span>}
            {dateStr && <span className="text-xs text-muted-foreground/60">{dateStr}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Carousel                                                           */
/* ------------------------------------------------------------------ */

type Props = {
  testimonials: Testimonial[];
};

export function TestimonialsCarousel({ testimonials }: Props) {
  const itemsPerPage = useItemsPerPage();
  const totalPages = Math.ceil(testimonials.length / itemsPerPage);
  const [currentPage, setCurrentPage] = useState(0);
  const isPaused = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Reset page when responsive breakpoint changes
  useEffect(() => {
    setCurrentPage(0);
  }, [itemsPerPage]);

  // Auto-advance
  const startTimer = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    if (totalPages <= 1) return;
    intervalRef.current = setInterval(() => {
      if (!isPaused.current) {
        setCurrentPage((p) => (p + 1) % totalPages);
      }
    }, 5000);
  }, [totalPages]);

  useEffect(() => {
    startTimer();
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [startTimer]);

  // Reset timer when user clicks a dot
  const goToPage = useCallback(
    (page: number) => {
      setCurrentPage(page);
      startTimer();
    },
    [startTimer],
  );

  const handleMouseEnter = () => {
    isPaused.current = true;
  };
  const handleMouseLeave = () => {
    isPaused.current = false;
  };

  if (testimonials.length === 0) return null;

  const showControls = totalPages > 1;

  // Build pages: each page is a slice of `itemsPerPage` items
  const pages: Testimonial[][] = [];
  for (let i = 0; i < totalPages; i++) {
    pages.push(testimonials.slice(i * itemsPerPage, (i + 1) * itemsPerPage));
  }

  return (
    <div onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave}>
      {/* Carousel viewport */}
      <div className="overflow-hidden">
        <div
          className="flex transition-transform duration-500 ease-in-out"
          style={{ transform: `translateX(-${currentPage * 100}%)` }}
        >
          {pages.map((page, pageIdx) => (
            <div
              key={pageIdx}
              className="grid w-full shrink-0 gap-6"
              style={{
                gridTemplateColumns: `repeat(${itemsPerPage}, minmax(0, 1fr))`,
              }}
            >
              {page.map((t) => (
                <TestimonialCard key={t.id} t={t} />
              ))}
              {/* Fill empty slots so grid doesn't collapse on last page */}
              {page.length < itemsPerPage &&
                Array.from({ length: itemsPerPage - page.length }).map((_, k) => (
                  <div key={`empty-${k}`} aria-hidden />
                ))}
            </div>
          ))}
        </div>
      </div>

      {/* Dot indicators */}
      {showControls && (
        <div className="mt-6 flex items-center justify-center gap-2">
          {Array.from({ length: totalPages }).map((_, i) => (
            <button
              key={i}
              onClick={() => goToPage(i)}
              aria-label={`Ir para pagina ${i + 1}`}
              className={`size-2.5 rounded-full transition-colors duration-300 ${
                i === currentPage ? "bg-gold" : "bg-gold/30 hover:bg-gold/50"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
