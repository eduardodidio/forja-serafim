# F25 — Depoimentos Moderados

**Status:** done
**Created:** 2026-11-30
**Description:** Sistema completo de depoimentos com submissao publica (sem auth), moderacao administrativa, e carrossel automatico na landing page.

## Overview

Atualmente o sistema de depoimentos ja possui CRUD basico no admin e exibicao na landing page.
Esta feature transforma o fluxo para incluir:

1. **Formulario publico** na landing page (nome opcional, email opcional, texto obrigatorio)
2. **Workflow de moderacao** — depoimentos entram como "pendentes" e so aparecem apos aprovacao
3. **Carrossel automatico** — depoimentos aprovados rodam em grupos de 3, com rotacao automatica
4. **Configuracao de limite** — maximo de depoimentos exibidos (padrao 9), configuravel no admin
5. **Gestao no admin** — aprovar, rejeitar, apagar depoimentos; apenas pendentes na fila de moderacao

## Data Model Changes

```typescript
type Testimonial = {
  id: string;           // UUID gerado no servidor
  name?: string;        // opcional (antes era obrigatorio)
  email?: string;       // novo campo, opcional
  text: string;         // obrigatorio, max 500 chars
  deck?: string;        // opcional, associado a colecao
  status: "pending" | "approved" | "rejected";  // novo campo
  createdAt: string;    // ISO timestamp
};

// Settings addition
type TestimonialsSettings = {
  maxDisplay: number;   // padrao 9
};
```

## Tasks

| Task | Title | Wave | Depends |
|------|-------|------|---------|
| F25-T01 | Migrar modelo de dados — adicionar id, status, email, createdAt | W1 | - |
| F25-T02 | Endpoint publico POST /api/public/testimonials (sem auth) | W1 | - |
| F25-T03 | Atualizar endpoints admin — filtro por status, approve/reject | W2 | T01 |
| F25-T04 | Admin UI — aba moderacao com fila de pendentes, approve/reject/delete | W2 | T01, T03 |
| F25-T05 | Admin UI — config maxDisplay em Settings | W2 | T01 |
| F25-T06 | Landing page — formulario publico de submissao | W3 | T02 |
| F25-T07 | Landing page — carrossel automatico (3 por vez, rotacao) | W3 | T01 |
| F25-T08 | Integracao e polish — migracao de dados existentes, testes e2e | W4 | T03-T07 |

## Waves

- **Wave 1 (T01, T02):** Fundacao — modelo de dados + endpoint publico
- **Wave 2 (T03, T04, T05):** Admin — endpoints de moderacao + UI de moderacao + config
- **Wave 3 (T06, T07):** Landing page — formulario + carrossel
- **Wave 4 (T08):** Integracao — migracao, testes, polish
