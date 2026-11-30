import { useState, useEffect } from "react";
import { CheckCircle, Send, AlertCircle } from "lucide-react";

type FormState = "idle" | "loading" | "success" | "error";

export function TestimonialForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [text, setText] = useState("");
  const [formState, setFormState] = useState<FormState>("idle");
  const [errorMsg, setErrorMsg] = useState("");

  // Reset form after success
  useEffect(() => {
    if (formState !== "success") return;
    const timer = setTimeout(() => {
      setName("");
      setEmail("");
      setText("");
      setFormState("idle");
      setErrorMsg("");
    }, 8000);
    return () => clearTimeout(timer);
  }, [formState]);

  const validateEmail = (value: string): boolean => {
    if (!value) return true; // optional
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    // Client-side validation
    const trimmed = text.trim();
    if (trimmed.length < 10) {
      setErrorMsg("O depoimento precisa ter pelo menos 10 caracteres.");
      return;
    }
    if (!validateEmail(email.trim())) {
      setErrorMsg("Por favor, insira um email valido.");
      return;
    }

    setFormState("loading");

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);

      const res = await fetch("/api/public/testimonials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || undefined,
          email: email.trim() || undefined,
          text: trimmed,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || `Erro ${res.status}. Tente novamente.`);
      }

      setFormState("success");
    } catch (err) {
      setFormState("error");
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg("A requisicao demorou muito. Tente novamente.");
      } else if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Erro ao enviar depoimento. Tente novamente.");
      }
    }
  };

  if (formState === "success") {
    return (
      <div className="mt-12 surface-card p-8 text-center">
        <CheckCircle className="mx-auto size-10 text-gold" />
        <p className="mt-4 text-lg font-display text-gold">Depoimento recebido com sucesso!</p>
        <p className="mt-2 max-w-lg mx-auto text-sm leading-relaxed text-muted-foreground">
          Ele sera analisado pela nossa equipe e, apos aprovacao, aparecera na secao de depoimentos.
          Obrigado por compartilhar sua experiencia!
        </p>
      </div>
    );
  }

  return (
    <div className="mt-12 surface-card p-8">
      <h3 className="text-xl font-display">Deixe seu depoimento</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Compartilhe sua experiencia com a Forja Serafim
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="testimonial-name" className="text-sm font-medium text-muted-foreground">
              Nome
            </label>
            <input
              id="testimonial-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Seu nome (opcional)"
              className="mt-1.5 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none transition-colors focus:border-gold/60"
            />
          </div>
          <div>
            <label
              htmlFor="testimonial-email"
              className="text-sm font-medium text-muted-foreground"
            >
              Email
            </label>
            <input
              id="testimonial-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Seu email (opcional)"
              className="mt-1.5 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none transition-colors focus:border-gold/60"
            />
          </div>
        </div>

        <div>
          <label htmlFor="testimonial-text" className="text-sm font-medium text-muted-foreground">
            Depoimento
          </label>
          <textarea
            id="testimonial-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            maxLength={500}
            placeholder="Conte sua experiencia..."
            className="mt-1.5 w-full resize-none rounded-xl border border-border bg-background px-4 py-3 text-sm leading-relaxed outline-none transition-colors focus:border-gold/60"
          />
          <p className="mt-1 text-xs text-muted-foreground/60">
            {text.trim().length < 10
              ? `Minimo 10 caracteres (${text.trim().length}/10)`
              : `${text.trim().length} caracteres`}
          </p>
        </div>

        {/* Error message */}
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-400" />
            <p className="text-sm text-red-400">{errorMsg}</p>
          </div>
        )}

        <button
          type="submit"
          disabled={formState === "loading"}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-gold px-7 py-3.5 text-sm font-medium text-primary-foreground transition-transform hover:scale-[1.03] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:scale-100"
        >
          {formState === "loading" ? (
            <>
              <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground" />
              Enviando...
            </>
          ) : (
            <>
              <Send className="size-4" />
              Enviar depoimento
            </>
          )}
        </button>
      </form>
    </div>
  );
}
