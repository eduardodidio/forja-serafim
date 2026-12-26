import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  statSync,
  unlinkSync,
} from "fs";
import { join, dirname, extname, resolve } from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";
import {
  readJson,
  readJsonSafe,
  writeJson,
  validateJson,
  DataCorruptionError,
} from "./lib/data-io.js";
import {
  COLLECTIONS_JSON,
  TESTIMONIALS_JSON,
  TESTIMONIALS_SETTINGS_JSON,
  SETTINGS_JSON,
  PRICING_JSON,
  COVERS_DIR,
  DECKS_DIR,
  TOKENS_DIR,
  MANUALS_DIR,
  VIDEOS_DIR,
  PROJECT_ROOT,
} from "./lib/paths.js";
import { toSlug } from "./lib/slug.js";
import { processImage, processCoverImage } from "./lib/image-processor.js";
import {
  gitPersist,
  gitPersistDebounced,
  getPersistState,
  getLastError,
  getRecentOps,
} from "./lib/git-persist.js";
import crypto from "crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ADMIN_HTML = join(__dirname, "..", "public", "index.html");
const LOGIN_HTML = join(__dirname, "..", "public", "login.html");
const PORT = parseInt(process.env.PORT || "3001", 10);
const PUBLIC_DIR = join(PROJECT_ROOT, "public");

const ALLOWED_ORIGINS = new Set([
  "http://localhost:3001",
  "http://localhost:3000",
  "https://forja-serafim.onrender.com",
]);

function getAllowedOrigin(req: Request): string {
  const origin = req.headers.get("Origin") || "";
  if (!origin) return ""; // same-origin requests may omit Origin
  return ALLOWED_ORIGINS.has(origin) ? origin : "";
}

function isValidSlug(s: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
}

function isValidUrl(url: string): boolean {
  if (url === "") return true; // empty is allowed
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

// Google OAuth config
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const ALLOWED_EMAILS = (process.env.ALLOWED_EMAILS || "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
// Stable secret — derives from GITHUB_TOKEN so sessions survive redeploys.
// Falls back to SESSION_SECRET env var, then random (dev only).
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  (process.env.GITHUB_TOKEN
    ? crypto.createHash("sha256").update(process.env.GITHUB_TOKEN).digest("hex")
    : crypto.randomBytes(32).toString("hex"));

const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

function signToken(payload: string): string {
  return crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
}

function createSession(email: string): string {
  const expires = Date.now() + SESSION_MAX_AGE;
  const payload = `${email}:${expires}`;
  return `${payload}:${signToken(payload)}`;
}

function getSession(req: Request): string | null {
  const cookie = req.headers.get("Cookie") || "";
  const match = cookie.match(/serafim_session=([^;]+)/);
  if (!match) return null;
  const parts = decodeURIComponent(match[1]).split(":");
  if (parts.length !== 3) return null;
  const [email, expiresStr, sig] = parts;
  const expires = parseInt(expiresStr, 10);
  if (isNaN(expires) || expires < Date.now()) return null;
  const payload = `${email}:${expiresStr}`;
  if (signToken(payload) !== sig) return null;
  return email;
}

function isAuthEnabled(): boolean {
  return GOOGLE_CLIENT_ID !== "" && ALLOWED_EMAILS.length > 0;
}

async function verifyGoogleToken(credential: string): Promise<string | null> {
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${credential}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { email?: string; aud?: string; email_verified?: string };
    if (data.aud !== GOOGLE_CLIENT_ID) return null;
    if (data.email_verified !== "true") return null;
    return data.email?.toLowerCase() || null;
  } catch {
    return null;
  }
}

type Token = {
  image: string;
  name: string;
  quantity: number;
};

type Collection = {
  slug: string;
  name: string;
  image: string;
  description: string;
  cardCount: number;
  sampleImages: string[];
  tokens: Token[];
  moxfieldUrl: string;
  deckcheckUrl: string;
  manualUrl: string;
  videoUrl: string;
  hidden: boolean;
};

type Testimonial = {
  id: string;
  name: string;
  email: string;
  text: string;
  deck: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
};

type Settings = {
  whatsappUrl: string;
  originCep: string;
  originAddress: string;
};

type PricingProduct = {
  id: string;
  label: string;
  subtitle: string;
  icon: string;
  cardCount?: string;
  standardPrice: number;
  foilPrice: number | null;
  unit: string;
  startsAt?: boolean;
  highlight: boolean;
  visible: boolean;
  order: number;
};

type PricingExtra = {
  id: string;
  label: string;
  description: string;
  icon: string;
  prices: { label: string; price: number; unit?: string }[];
};

type ShippingRegion = {
  region: string;
  states: string[];
  pacPrice: number;
  pacDays: string;
  sedexPrice: number;
  sedexDays: string;
};

type PricingData = {
  products: PricingProduct[];
  extras: PricingExtra[];
  notes: string[];
  shippingRegions: ShippingRegion[];
};

function json(data: unknown, status = 200, req?: Request) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  };
  if (req) {
    const origin = getAllowedOrigin(req);
    if (origin) headers["Access-Control-Allow-Origin"] = origin;
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function cors(req: Request) {
  const origin = getAllowedOrigin(req);
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Credentials": "true",
    },
  });
}

async function handleRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;

  if (method === "OPTIONS") return cors(req);

  // --- Health check (no auth, minimal response for keep-alive pings) ---
  if (path === "/health") {
    return new Response("ok", { headers: { "Content-Type": "text/plain" } });
  }

  // --- Auth routes (always accessible) ---

  // Login page
  if (path === "/login" || path === "/login/") {
    if (!isAuthEnabled()) {
      return new Response(null, { status: 302, headers: { Location: "/admin/" } });
    }
    const html = existsSync(LOGIN_HTML)
      ? readFileSync(LOGIN_HTML, "utf-8").replace("__GOOGLE_CLIENT_ID__", GOOGLE_CLIENT_ID)
      : `<html><body>Login page not found. Set GOOGLE_CLIENT_ID.</body></html>`;
    return new Response(html, {
      headers: {
        "Content-Type": "text/html",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
      },
    });
  }

  // Google auth callback
  if (path === "/auth/google" && method === "POST") {
    const body = (await req.json()) as { credential?: string };
    if (!body.credential) return json({ error: "Missing credential" }, 400, req);

    const email = await verifyGoogleToken(body.credential);
    if (!email) return json({ error: "Token invalido" }, 401, req);
    if (!ALLOWED_EMAILS.includes(email)) {
      return json({ error: `Email ${email} nao autorizado` }, 403, req);
    }

    const token = createSession(email);
    return new Response(JSON.stringify({ ok: true, email }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": `serafim_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${url.protocol === "https:" ? "; Secure" : ""}`,
      },
    });
  }

  // Logout
  if (path === "/auth/logout") {
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/login",
        "Set-Cookie": "serafim_session=; Path=/; Max-Age=0",
      },
    });
  }

  // --- Public API (no auth required) ---

  if (path === "/api/public/testimonials" && method === "POST") {
    // Allow CORS from any origin for this public endpoint
    const corsHeaders: Record<string, string> = {
      "Access-Control-Allow-Origin": req.headers.get("Origin") || "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    let body: { name?: string; email?: string; text?: string };
    try {
      body = (await req.json()) as { name?: string; email?: string; text?: string };
    } catch {
      return json({ error: "JSON invalido." }, 400, req);
    }

    // Validate text (required, 10-500 chars)
    if (!body.text || typeof body.text !== "string" || body.text.trim().length === 0) {
      return json({ error: "O depoimento deve ter entre 10 e 500 caracteres." }, 400, req);
    }
    const trimmedText = body.text.trim();
    if (trimmedText.length < 10 || trimmedText.length > 500) {
      return json({ error: "O depoimento deve ter entre 10 e 500 caracteres." }, 400, req);
    }

    // Validate name (optional, max 100 chars)
    const name = body.name?.trim() || "Anonimo";
    if (name.length > 100) {
      return json({ error: "O nome deve ter no maximo 100 caracteres." }, 400, req);
    }

    // Validate email (optional, basic format if provided)
    const email = body.email?.trim() || "";
    if (email && (!email.includes("@") || !email.includes("."))) {
      return json({ error: "Formato de email invalido." }, 400, req);
    }

    // Check for duplicate text
    type TestimonialEntry = {
      id?: string;
      name: string;
      email?: string;
      text: string;
      deck: string;
      status?: string;
      createdAt?: string;
    };
    const testimonials = readJsonSafe<TestimonialEntry[]>(TESTIMONIALS_JSON, []);
    if (testimonials.some((t) => t.text === trimmedText)) {
      return json({ error: "Este depoimento ja foi enviado." }, 400, req);
    }

    // Create testimonial
    const testimonial: TestimonialEntry = {
      id: crypto.randomUUID(),
      name,
      email,
      text: trimmedText,
      deck: "",
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    testimonials.push(testimonial);
    writeJson(TESTIMONIALS_JSON, testimonials);
    gitPersist("Novo depoimento pendente");

    return new Response(
      JSON.stringify({
        message:
          "Depoimento recebido com sucesso! Ele sera analisado pela nossa equipe e, apos aprovacao, aparecera na secao de depoimentos. Obrigado por compartilhar sua experiencia!",
      }),
      {
        status: 201,
        headers: {
          "Content-Type": "application/json",
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
          ...corsHeaders,
        },
      },
    );
  }

  // --- Auth gate: only protect /admin and /api routes ---
  if (isAuthEnabled() && (path.startsWith("/admin") || path.startsWith("/api/"))) {
    const email = getSession(req);
    if (!email) {
      if (path.startsWith("/api/")) {
        return json({ error: "Nao autenticado" }, 401, req);
      }
      return new Response(null, { status: 302, headers: { Location: "/login" } });
    }
  }

  // CSRF: reject state-changing API requests from disallowed cross-origins
  // Same-origin requests (no Origin header) are always allowed
  if (path.startsWith("/api/") && method !== "GET" && method !== "OPTIONS") {
    const origin = req.headers.get("Origin");
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return json({ error: "Origem nao permitida." }, 403, req);
    }
  }

  // Serve admin UI
  if (path === "/admin") {
    return new Response(null, { status: 302, headers: { Location: "/admin/" } });
  }

  if (path === "/admin/" || path === "/admin/index.html") {
    const html = readFileSync(ADMIN_HTML, "utf-8");
    return new Response(html, {
      headers: {
        "Content-Type": "text/html",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
      },
    });
  }

  // --- Collections API ---

  if (path === "/api/collections" && method === "GET") {
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    for (const col of collections) {
      const coverPath = join(PUBLIC_DIR, col.image.replace(/^\//, ""));
      if (existsSync(coverPath)) {
        const mtime = statSync(coverPath).mtimeMs;
        col.image = `${col.image.split("?")[0]}?v=${Math.floor(mtime)}`;
      }
      col.sampleImages = col.sampleImages.map((img) => {
        const imgPath = join(PUBLIC_DIR, img.replace(/^\//, ""));
        if (existsSync(imgPath)) {
          const mtime = statSync(imgPath).mtimeMs;
          return `${img.split("?")[0]}?v=${Math.floor(mtime)}`;
        }
        return img;
      });
      col.tokens = (col.tokens ?? []).map((t) => {
        const tPath = join(PUBLIC_DIR, t.image.replace(/^\//, ""));
        if (existsSync(tPath)) {
          const mtime = statSync(tPath).mtimeMs;
          return { ...t, image: `${t.image.split("?")[0]}?v=${Math.floor(mtime)}` };
        }
        return t;
      });
    }
    return json(collections, 200, req);
  }

  if (path === "/api/collections" && method === "POST") {
    const body = (await req.json()) as Partial<Collection>;
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);

    if (!body.name || !body.description || !body.cardCount || body.cardCount <= 0) {
      return json({ error: "Nome, descricao e cardCount (>0) sao obrigatorios." }, 400, req);
    }
    if (body.name.length > 100)
      return json({ error: "Nome da colecao deve ter no maximo 100 caracteres." }, 400, req);
    if (body.description.length > 500)
      return json({ error: "Descricao deve ter no maximo 500 caracteres." }, 400, req);
    if (body.moxfieldUrl && body.moxfieldUrl.length > 500)
      return json({ error: "moxfieldUrl deve ter no maximo 500 caracteres." }, 400, req);
    if (body.deckcheckUrl && body.deckcheckUrl.length > 500)
      return json({ error: "deckcheckUrl deve ter no maximo 500 caracteres." }, 400, req);

    const slug = toSlug(body.name);
    if (collections.some((c) => c.slug === slug)) {
      return json({ error: `Ja existe colecao com slug "${slug}".` }, 409, req);
    }

    if (body.moxfieldUrl && !isValidUrl(body.moxfieldUrl)) {
      return json({ error: "moxfieldUrl deve ser uma URL valida (http/https)." }, 400, req);
    }
    if (body.deckcheckUrl && !isValidUrl(body.deckcheckUrl)) {
      return json({ error: "deckcheckUrl deve ser uma URL valida (http/https)." }, 400, req);
    }

    const newCol: Collection = {
      slug,
      name: body.name,
      image: `/images/covers/${slug}.jpg`,
      description: body.description,
      cardCount: body.cardCount,
      sampleImages: [],
      tokens: [],
      moxfieldUrl: body.moxfieldUrl ?? "",
      deckcheckUrl: body.deckcheckUrl ?? "",
      manualUrl: "",
      videoUrl: "",
      hidden: body.hidden ?? false,
    };

    collections.push(newCol);
    writeJson(COLLECTIONS_JSON, collections);
    gitPersist(`Criar colecao: ${newCol.name}`);
    return json(newCol, 201, req);
  }

  const colMatch = path.match(/^\/api\/collections\/([^/]+)$/);
  if (colMatch) {
    const slug = colMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const idx = collections.findIndex((c) => c.slug === slug);

    if (idx === -1) return json({ error: "Colecao nao encontrada." }, 404, req);

    if (method === "PUT") {
      const body = (await req.json()) as Partial<Collection>;
      if (body.name !== undefined && body.name.length > 100)
        return json({ error: "Nome da colecao deve ter no maximo 100 caracteres." }, 400, req);
      if (body.description !== undefined && body.description.length > 500)
        return json({ error: "Descricao deve ter no maximo 500 caracteres." }, 400, req);
      if (body.moxfieldUrl !== undefined && body.moxfieldUrl.length > 500)
        return json({ error: "moxfieldUrl deve ter no maximo 500 caracteres." }, 400, req);
      if (body.deckcheckUrl !== undefined && body.deckcheckUrl.length > 500)
        return json({ error: "deckcheckUrl deve ter no maximo 500 caracteres." }, 400, req);
      if (body.moxfieldUrl !== undefined && !isValidUrl(body.moxfieldUrl)) {
        return json({ error: "moxfieldUrl deve ser uma URL valida (http/https)." }, 400, req);
      }
      if (body.deckcheckUrl !== undefined && !isValidUrl(body.deckcheckUrl)) {
        return json({ error: "deckcheckUrl deve ser uma URL valida (http/https)." }, 400, req);
      }
      const col = collections[idx]!;
      if (body.name !== undefined) col.name = body.name;
      if (body.description !== undefined) col.description = body.description;
      if (body.cardCount !== undefined && body.cardCount > 0) col.cardCount = body.cardCount;
      if (body.moxfieldUrl !== undefined) col.moxfieldUrl = body.moxfieldUrl;
      if (body.deckcheckUrl !== undefined) col.deckcheckUrl = body.deckcheckUrl;
      if (body.hidden !== undefined) col.hidden = body.hidden;
      if (body.sampleImages !== undefined) col.sampleImages = body.sampleImages;
      if (body.tokens !== undefined) col.tokens = body.tokens;
      writeJson(COLLECTIONS_JSON, collections);
      gitPersistDebounced(`Editar colecao: ${slug}`);
      return json(col, 200, req);
    }

    if (method === "DELETE") {
      const removed = collections.splice(idx, 1)[0]!;
      writeJson(COLLECTIONS_JSON, collections);
      gitPersist(`Remover colecao: ${slug}`);
      return json(removed, 200, req);
    }
  }

  // Upload cover
  const coverMatch = path.match(/^\/api\/collections\/([^/]+)\/cover$/);
  if (coverMatch && method === "POST") {
    const slug = coverMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) return json({ error: "Nenhum arquivo enviado." }, 400, req);

    const allowedImageTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedImageTypes.includes(file.type)) {
      return json({ error: "Arquivo deve ser uma imagem (JPEG, PNG ou WebP)." }, 400, req);
    }

    if (!existsSync(COVERS_DIR)) mkdirSync(COVERS_DIR, { recursive: true });

    const buffer = Buffer.from(await file.arrayBuffer());
    const dest = join(COVERS_DIR, `${slug}.jpg`);
    await processCoverImage(buffer, dest);

    // Update collections.json with CLEAN path (no cache-bust in persisted data)
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const col = collections.find((c) => c.slug === slug);
    if (col) {
      col.image = `/images/covers/${slug}.jpg`;
      writeJson(COLLECTIONS_JSON, collections);
    }

    gitPersist(`Atualizar capa: ${slug}`);
    // Response includes cache-bust for immediate UI use
    const mtime = statSync(dest).mtimeMs;
    return json({ path: `/images/covers/${slug}.jpg?v=${Math.floor(mtime)}` }, 200, req);
  }

  // Upload manual PDF
  const manualMatch = path.match(/^\/api\/collections\/([^/]+)\/manual$/);
  if (manualMatch && method === "POST") {
    const slug = manualMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) return json({ error: "Nenhum arquivo enviado." }, 400, req);
    const isPdf =
      file.name.toLowerCase().endsWith(".pdf") &&
      (file.type === "application/pdf" || file.type === "");
    if (!isPdf) return json({ error: "Arquivo deve ser PDF." }, 400, req);

    if (!existsSync(MANUALS_DIR)) mkdirSync(MANUALS_DIR, { recursive: true });
    const dest = join(MANUALS_DIR, `${slug}.pdf`);
    const buffer = Buffer.from(await file.arrayBuffer());
    await Bun.write(dest, buffer);

    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const col = collections.find((c) => c.slug === slug);
    if (col) {
      col.manualUrl = `/manuals/${slug}.pdf`;
      writeJson(COLLECTIONS_JSON, collections);
    }

    gitPersist(`Upload manual: ${slug}`);
    return json({ path: `/manuals/${slug}.pdf` }, 200, req);
  }

  // Upload / delete demo video
  const videoMatch = path.match(/^\/api\/collections\/([^/]+)\/video$/);
  if (videoMatch) {
    const slug = videoMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);

    if (method === "POST") {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      if (!file) return json({ error: "Nenhum arquivo enviado." }, 400, req);
      if (file.type !== "video/mp4") {
        return json({ error: "Apenas arquivos MP4 sao aceitos." }, 400, req);
      }
      const MAX_VIDEO_SIZE = 50 * 1024 * 1024; // 50 MB
      if (file.size > MAX_VIDEO_SIZE) {
        return json({ error: "Video deve ter no maximo 50 MB." }, 400, req);
      }

      if (!existsSync(VIDEOS_DIR)) mkdirSync(VIDEOS_DIR, { recursive: true });
      const dest = join(VIDEOS_DIR, `${slug}.mp4`);
      const buffer = Buffer.from(await file.arrayBuffer());
      await Bun.write(dest, buffer);

      const collections = readJson<Collection[]>(COLLECTIONS_JSON);
      const col = collections.find((c) => c.slug === slug);
      if (col) {
        col.videoUrl = `/videos/decks/${slug}.mp4`;
        writeJson(COLLECTIONS_JSON, collections);
      }

      gitPersist(`Upload video: ${slug}`);
      return json({ path: `/videos/decks/${slug}.mp4` }, 200, req);
    }

    if (method === "DELETE") {
      const collections = readJson<Collection[]>(COLLECTIONS_JSON);
      const col = collections.find((c) => c.slug === slug);
      if (!col) return json({ error: "Colecao nao encontrada." }, 404, req);
      if (!col.videoUrl) return json({ error: "Colecao nao possui video." }, 404, req);

      const videoPath = join(VIDEOS_DIR, `${slug}.mp4`);
      try {
        if (existsSync(videoPath)) unlinkSync(videoPath);
      } catch (err) {
        console.error(`Failed to delete video ${videoPath}:`, err);
      }

      col.videoUrl = "";
      writeJson(COLLECTIONS_JSON, collections);
      gitPersist(`Remover video: ${slug}`);
      return json(col, 200, req);
    }
  }

  // Reorder sample images
  const reorderMatch = path.match(/^\/api\/collections\/([^/]+)\/images\/reorder$/);
  if (reorderMatch && method === "PUT") {
    const slug = reorderMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const col = collections.find((c) => c.slug === slug);
    if (!col) return json({ error: "Colecao nao encontrada." }, 404, req);

    const body = (await req.json()) as { sampleImages?: string[] };
    if (!body.sampleImages || !Array.isArray(body.sampleImages)) {
      return json({ error: "sampleImages deve ser um array." }, 400, req);
    }

    // Validate all paths exist in current array
    const currentSet = new Set(col.sampleImages);
    for (const img of body.sampleImages) {
      if (!currentSet.has(img)) {
        return json({ error: `Imagem "${img}" nao encontrada na colecao.` }, 400, req);
      }
    }

    col.sampleImages = body.sampleImages;
    writeJson(COLLECTIONS_JSON, collections);
    gitPersistDebounced(`Reordenar imagens: ${slug}`);
    return json(col, 200, req);
  }

  // Delete a sample image
  const imageDeleteMatch = path.match(/^\/api\/collections\/([^/]+)\/images\/([^/]+)$/);
  if (imageDeleteMatch && method === "DELETE") {
    const slug = imageDeleteMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const filename = imageDeleteMatch[2]!;
    // Prevent path traversal
    if (filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
      return json({ error: "Nome de arquivo invalido." }, 400, req);
    }
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const col = collections.find((c) => c.slug === slug);
    if (!col) return json({ error: "Colecao nao encontrada." }, 404, req);

    const imagePath = `/images/decks/${slug}/${filename}`;
    const idx = col.sampleImages.indexOf(imagePath);
    if (idx === -1) return json({ error: "Imagem nao encontrada na colecao." }, 404, req);

    // Remove from array
    col.sampleImages.splice(idx, 1);
    writeJson(COLLECTIONS_JSON, collections);

    // Delete physical file
    const physicalPath = join(DECKS_DIR, slug, filename);
    try {
      if (existsSync(physicalPath)) unlinkSync(physicalPath);
    } catch (err) {
      console.error(`Failed to delete file ${physicalPath}:`, err);
    }

    gitPersist(`Remover imagem: ${slug}/${filename}`);
    return json(col, 200, req);
  }

  // Upload deck images (process with watermark)
  const imagesMatch = path.match(/^\/api\/collections\/([^/]+)\/images$/);
  if (imagesMatch && method === "POST") {
    const slug = imagesMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const formData = await req.formData();
    const files = formData.getAll("files") as File[];

    if (files.length === 0) return json({ error: "Nenhuma imagem enviada." }, 400, req);

    const allowedImageTypes = ["image/jpeg", "image/png", "image/webp"];
    const invalidFiles = files.filter((f) => !allowedImageTypes.includes(f.type));
    if (invalidFiles.length > 0) {
      return json(
        {
          error: `Arquivos invalidos: ${invalidFiles.map((f) => f.name).join(", ")}. Apenas JPEG, PNG e WebP.`,
        },
        400,
        req,
      );
    }

    // Validate limit of 6 sample images
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const col = collections.find((c) => c.slug === slug);
    if (col && col.sampleImages.length + files.length > 6) {
      return json({ error: "Maximo de 6 imagens de amostra por colecao." }, 400, req);
    }

    const destDir = join(DECKS_DIR, slug);
    if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true });

    const processed: string[] = [];
    const failed: Array<{ file: string; error: string }> = [];

    for (const file of files) {
      const ext = extname(file.name).toLowerCase();
      if (![".png", ".jpg", ".jpeg", ".webp"].includes(ext)) continue;

      const baseName = file.name.replace(extname(file.name), "");
      const safeName = baseName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .toLowerCase();

      const buffer = Buffer.from(await file.arrayBuffer());
      const outputPath = join(destDir, `${safeName}.jpg`);
      try {
        await processImage(buffer, outputPath);
        processed.push(`/images/decks/${slug}/${safeName}.jpg`);
      } catch (err) {
        console.error(`Failed to process ${file.name}:`, err);
        failed.push({ file: file.name, error: String(err) });
      }
    }

    gitPersist(`Upload amostras: ${slug}`);
    return json({ processed, failed }, 200, req);
  }

  // --- Token endpoints ---

  // Upload tokens (multipart: files + names + quantities)
  const tokensUploadMatch = path.match(/^\/api\/collections\/([^/]+)\/tokens$/);
  if (tokensUploadMatch && method === "POST") {
    const slug = tokensUploadMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const col = collections.find((c) => c.slug === slug);
    if (!col) return json({ error: "Colecao nao encontrada." }, 404, req);

    const formData = await req.formData();
    const files = formData.getAll("files") as File[];
    const namesRaw = formData.get("names") as string | null;
    const quantitiesRaw = formData.get("quantities") as string | null;

    if (files.length === 0) return json({ error: "Nenhuma imagem enviada." }, 400, req);

    let names: string[];
    let quantities: number[];
    try {
      names = JSON.parse(namesRaw || "[]");
      quantities = JSON.parse(quantitiesRaw || "[]");
    } catch {
      return json({ error: "names e quantities devem ser arrays JSON validos." }, 400, req);
    }

    if (names.length !== files.length || quantities.length !== files.length) {
      return json(
        { error: "O numero de names e quantities deve ser igual ao numero de arquivos." },
        400,
        req,
      );
    }

    for (const q of quantities) {
      if (typeof q !== "number" || q <= 0 || !Number.isInteger(q)) {
        return json({ error: "Todas as quantidades devem ser inteiros maiores que 0." }, 400, req);
      }
    }

    const allowedImageTypes = ["image/jpeg", "image/png", "image/webp"];
    const invalidFiles = files.filter((f) => !allowedImageTypes.includes(f.type));
    if (invalidFiles.length > 0) {
      return json(
        {
          error: `Arquivos invalidos: ${invalidFiles.map((f) => f.name).join(", ")}. Apenas JPEG, PNG e WebP.`,
        },
        400,
        req,
      );
    }

    const destDir = join(TOKENS_DIR, slug);
    if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true });

    // Ensure tokens array exists (backward compat)
    if (!col.tokens) col.tokens = [];

    const processed: Token[] = [];
    const failed: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i]!;
      const tokenName = names[i]!;
      const quantity = quantities[i]!;

      const baseName = file.name.replace(extname(file.name), "");
      const safeName = baseName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .toLowerCase();

      const buffer = Buffer.from(await file.arrayBuffer());
      const outputPath = join(destDir, `${safeName}.jpg`);
      try {
        await processImage(buffer, outputPath);
        const token: Token = {
          image: `/images/tokens/${slug}/${safeName}.jpg`,
          name: tokenName,
          quantity,
        };
        processed.push(token);
        col.tokens.push(token);
      } catch (err) {
        console.error(`Failed to process token ${file.name}:`, err);
        failed.push(file.name);
      }
    }

    writeJson(COLLECTIONS_JSON, collections);
    gitPersist(`Upload tokens: ${slug}`);
    return json({ processed, failed }, 200, req);
  }

  // Reorder tokens
  const tokensReorderMatch = path.match(/^\/api\/collections\/([^/]+)\/tokens\/reorder$/);
  if (tokensReorderMatch && method === "PUT") {
    const slug = tokensReorderMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const col = collections.find((c) => c.slug === slug);
    if (!col) return json({ error: "Colecao nao encontrada." }, 404, req);

    const body = (await req.json()) as { tokens?: Token[] };
    if (!body.tokens || !Array.isArray(body.tokens)) {
      return json({ error: "tokens deve ser um array." }, 400, req);
    }

    // Validate all images exist in current tokens
    const currentImages = new Set((col.tokens || []).map((t) => t.image));
    for (const token of body.tokens) {
      if (!currentImages.has(token.image)) {
        return json({ error: `Token "${token.image}" nao encontrado na colecao.` }, 400, req);
      }
    }

    col.tokens = body.tokens;
    writeJson(COLLECTIONS_JSON, collections);
    gitPersistDebounced(`Reordenar tokens: ${slug}`);
    return json(col, 200, req);
  }

  // Delete a token
  const tokenDeleteMatch = path.match(/^\/api\/collections\/([^/]+)\/tokens\/([^/]+)$/);
  if (tokenDeleteMatch && method === "DELETE") {
    const slug = tokenDeleteMatch[1]!;
    if (!isValidSlug(slug)) return json({ error: "Slug invalido." }, 400, req);
    const filename = tokenDeleteMatch[2]!;
    // Prevent path traversal
    if (filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
      return json({ error: "Nome de arquivo invalido." }, 400, req);
    }
    const collections = readJson<Collection[]>(COLLECTIONS_JSON);
    const col = collections.find((c) => c.slug === slug);
    if (!col) return json({ error: "Colecao nao encontrada." }, 404, req);

    const imagePath = `/images/tokens/${slug}/${filename}`;
    const idx = (col.tokens || []).findIndex((t) => t.image === imagePath);
    if (idx === -1) return json({ error: "Token nao encontrado na colecao." }, 404, req);

    // Remove from array
    col.tokens.splice(idx, 1);
    writeJson(COLLECTIONS_JSON, collections);

    // Delete physical file
    const physicalPath = join(TOKENS_DIR, slug, filename);
    try {
      if (existsSync(physicalPath)) unlinkSync(physicalPath);
    } catch (err) {
      console.error(`Failed to delete token file ${physicalPath}:`, err);
    }

    gitPersist(`Remover token: ${slug}/${filename}`);
    return json(col, 200, req);
  }

  // --- Testimonials API ---

  if (path === "/api/testimonials" && method === "GET") {
    const testimonials = readJson<Testimonial[]>(TESTIMONIALS_JSON);
    const statusFilter = url.searchParams.get("status") || "all";
    if (statusFilter === "all") {
      return json(testimonials, 200, req);
    }
    return json(
      testimonials.filter((t) => t.status === statusFilter),
      200,
      req,
    );
  }

  if (path === "/api/testimonials" && method === "POST") {
    const body = (await req.json()) as Partial<Testimonial>;
    if (!body.name || !body.text)
      return json({ error: "Nome e texto sao obrigatorios." }, 400, req);
    if (body.name.length > 100)
      return json({ error: "Nome deve ter no maximo 100 caracteres." }, 400, req);
    if (body.text.length > 500)
      return json({ error: "Texto do depoimento deve ter no maximo 500 caracteres." }, 400, req);
    if (body.deck && body.deck.length > 100)
      return json({ error: "Nome do deck deve ter no maximo 100 caracteres." }, 400, req);

    const testimonials = readJson<Testimonial[]>(TESTIMONIALS_JSON);
    const t: Testimonial = {
      id: crypto.randomUUID(),
      name: body.name,
      email: body.email ?? "",
      text: body.text,
      deck: body.deck ?? "",
      status: body.status ?? "approved",
      createdAt: new Date().toISOString(),
    };
    testimonials.push(t);
    writeJson(TESTIMONIALS_JSON, testimonials);
    gitPersist("Adicionar depoimento");
    return json(t, 201, req);
  }

  // Testimonials settings (must come before :id routes)
  if (path === "/api/testimonials/settings" && method === "GET") {
    const settings = readJsonSafe<{ maxDisplay: number }>(TESTIMONIALS_SETTINGS_JSON, {
      maxDisplay: 9,
    });
    return json(settings, 200, req);
  }

  if (path === "/api/testimonials/settings" && method === "PUT") {
    const body = (await req.json()) as { maxDisplay?: unknown };
    const maxDisplay = body.maxDisplay;
    if (
      typeof maxDisplay !== "number" ||
      !Number.isInteger(maxDisplay) ||
      maxDisplay < 3 ||
      maxDisplay > 30
    ) {
      return json({ error: "maxDisplay deve ser um numero inteiro entre 3 e 30." }, 400, req);
    }
    writeJson(TESTIMONIALS_SETTINGS_JSON, { maxDisplay });
    gitPersist("Atualizar config depoimentos");
    return json({ maxDisplay }, 200, req);
  }

  // Approve / Reject testimonial (must come before generic :id route)
  const approveMatch = path.match(/^\/api\/testimonials\/([^/]+)\/approve$/);
  if (approveMatch && method === "PATCH") {
    const id = approveMatch[1]!;
    const testimonials = readJson<Testimonial[]>(TESTIMONIALS_JSON);
    const t = testimonials.find((t) => t.id === id);
    if (!t) return json({ error: "Depoimento nao encontrado." }, 404, req);
    t.status = "approved";
    writeJson(TESTIMONIALS_JSON, testimonials);
    gitPersist("Aprovar depoimento");
    return json(t, 200, req);
  }

  const rejectMatch = path.match(/^\/api\/testimonials\/([^/]+)\/reject$/);
  if (rejectMatch && method === "PATCH") {
    const id = rejectMatch[1]!;
    const testimonials = readJson<Testimonial[]>(TESTIMONIALS_JSON);
    const t = testimonials.find((t) => t.id === id);
    if (!t) return json({ error: "Depoimento nao encontrado." }, 404, req);
    t.status = "rejected";
    writeJson(TESTIMONIALS_JSON, testimonials);
    gitPersist("Rejeitar depoimento");
    return json(t, 200, req);
  }

  // Generic testimonial by id (PUT, DELETE)
  const testMatch = path.match(/^\/api\/testimonials\/([^/]+)$/);
  if (testMatch) {
    const id = testMatch[1]!;
    const testimonials = readJson<Testimonial[]>(TESTIMONIALS_JSON);
    const idx = testimonials.findIndex((t) => t.id === id);

    if (idx === -1) return json({ error: "Depoimento nao encontrado." }, 404, req);

    if (method === "PUT") {
      const body = (await req.json()) as Partial<Testimonial>;
      if (body.name !== undefined && body.name.length > 100)
        return json({ error: "Nome deve ter no maximo 100 caracteres." }, 400, req);
      if (body.text !== undefined && body.text.length > 500)
        return json({ error: "Texto do depoimento deve ter no maximo 500 caracteres." }, 400, req);
      if (body.deck !== undefined && body.deck.length > 100)
        return json({ error: "Nome do deck deve ter no maximo 100 caracteres." }, 400, req);
      const t = testimonials[idx]!;
      if (body.name !== undefined) t.name = body.name;
      if (body.email !== undefined) t.email = body.email;
      if (body.text !== undefined) t.text = body.text;
      if (body.deck !== undefined) t.deck = body.deck;
      if (body.status !== undefined) t.status = body.status;
      writeJson(TESTIMONIALS_JSON, testimonials);
      gitPersist("Editar depoimento");
      return json(t, 200, req);
    }

    if (method === "DELETE") {
      const removed = testimonials.splice(idx, 1)[0]!;
      writeJson(TESTIMONIALS_JSON, testimonials);
      gitPersist("Remover depoimento");
      return json(removed, 200, req);
    }
  }

  // --- Pricing API ---

  if (path === "/api/pricing" && method === "GET") {
    return json(readJson<PricingData>(PRICING_JSON), 200, req);
  }

  if (path === "/api/pricing" && method === "PUT") {
    const body = (await req.json()) as PricingData;
    if (!body.products || !Array.isArray(body.products)) {
      return json({ error: "products array required" }, 400, req);
    }
    writeJson(PRICING_JSON, body);
    gitPersistDebounced("Atualizar tabela de precos");
    return json(body, 200, req);
  }

  if (path.startsWith("/api/pricing/product/") && method === "PUT") {
    const productId = path.replace("/api/pricing/product/", "");
    const body = (await req.json()) as Partial<PricingProduct>;
    const data = readJson<PricingData>(PRICING_JSON);
    const idx = data.products.findIndex((p) => p.id === productId);
    if (idx === -1) return json({ error: "Product not found" }, 404, req);
    if (body.standardPrice !== undefined && body.standardPrice < 0) {
      return json({ error: "Price must be non-negative" }, 400, req);
    }
    if (body.foilPrice !== undefined && body.foilPrice !== null && body.foilPrice < 0) {
      return json({ error: "Price must be non-negative" }, 400, req);
    }
    data.products[idx] = { ...data.products[idx], ...body, id: productId };
    writeJson(PRICING_JSON, data);
    gitPersistDebounced("Atualizar produto: " + productId);
    return json(data.products[idx], 200, req);
  }

  if (path === "/api/pricing/notes" && method === "PUT") {
    const body = (await req.json()) as { notes: string[] };
    if (!Array.isArray(body.notes)) {
      return json({ error: "notes array required" }, 400, req);
    }
    const data = readJson<PricingData>(PRICING_JSON);
    data.notes = body.notes;
    writeJson(PRICING_JSON, data);
    gitPersistDebounced("Atualizar notas de precos");
    return json({ notes: data.notes }, 200, req);
  }

  if (path === "/api/pricing/shipping" && method === "PUT") {
    const body = (await req.json()) as { shippingRegions: ShippingRegion[] };
    if (!Array.isArray(body.shippingRegions)) {
      return json({ error: "shippingRegions array required" }, 400, req);
    }
    const data = readJson<PricingData>(PRICING_JSON);
    data.shippingRegions = body.shippingRegions;
    writeJson(PRICING_JSON, data);
    gitPersistDebounced("Atualizar tabela de frete");
    return json({ shippingRegions: data.shippingRegions }, 200, req);
  }

  // --- Settings API ---

  if (path === "/api/settings" && method === "GET") {
    return json(readJson<Settings>(SETTINGS_JSON), 200, req);
  }

  if (path === "/api/settings" && method === "PUT") {
    const body = (await req.json()) as Partial<Settings>;
    const settings = readJson<Settings>(SETTINGS_JSON);
    if (body.whatsappUrl !== undefined) settings.whatsappUrl = body.whatsappUrl;
    if (body.originCep !== undefined) settings.originCep = body.originCep;
    if (body.originAddress !== undefined) settings.originAddress = body.originAddress;
    writeJson(SETTINGS_JSON, settings);
    gitPersist("Atualizar configuracoes");
    return json(settings, 200, req);
  }

  // --- Persist status ---

  if (path === "/api/persist-status" && method === "GET") {
    return json(
      { state: getPersistState(), error: getLastError(), recent: getRecentOps() },
      200,
      req,
    );
  }

  if (path === "/api/persist-retry" && method === "POST") {
    gitPersist("Retry: re-push pending changes");
    return json({ state: getPersistState() }, 200, req);
  }

  // --- Publish (build + commit + push) ---

  if (path === "/api/publish" && method === "POST") {
    const steps: string[] = [];
    const opts = { cwd: PROJECT_ROOT, encoding: "utf-8" as const };

    try {
      // 1. Build
      steps.push("Compilando site...");
      console.log("[publish] Building...");
      execSync("bun run build", { ...opts, stdio: "pipe" });
      steps.push("Build concluido.");
      console.log("[publish] Build done.");

      // 2. Persist to git (reuse gitPersist — AWAIT here, unlike mutation endpoints)
      steps.push("Salvando no git...");
      console.log("[publish] Persisting...");
      const result = await gitPersist("Publicar site");

      if (result.committed) {
        steps.push("Alteracoes salvas no git.");
      } else {
        steps.push("Dados ja estavam salvos.");
      }

      if (result.pushed) {
        steps.push("Enviado para o GitHub.");
      } else if (result.error) {
        steps.push(`Erro ao enviar: ${result.error}`);
        return json({ success: false, steps }, 500, req);
      } else {
        steps.push("Codigo ja estava no GitHub.");
      }

      console.log("[publish] Done:", steps);
      return json({ success: true, steps }, 200, req);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const stderr =
        err && typeof err === "object" && "stderr" in err
          ? String((err as { stderr: unknown }).stderr).trim()
          : "";
      const detail = stderr ? `${msg} — ${stderr}` : msg;
      console.error("Publish error:", detail);
      return json({ success: false, steps: [...steps, `Erro: ${detail}`] }, 500, req);
    }
  }

  // --- Serve static files ---
  const MIME_TYPES: Record<string, string> = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "application/javascript",
    ".json": "application/json",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".pdf": "application/pdf",
    ".mp4": "video/mp4",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".xml": "application/xml",
    ".txt": "text/plain",
  };

  // Try public/ first for mutable assets (covers, decks, manuals),
  // then dist/ for built site, then public/ for remaining static assets
  const DIST_DIR = join(PROJECT_ROOT, "dist");
  const isMutableAsset =
    path.startsWith("/images/covers/") ||
    path.startsWith("/images/decks/") ||
    path.startsWith("/images/tokens/") ||
    path.startsWith("/manuals/") ||
    path.startsWith("/videos/decks/");
  const searchDirs = isMutableAsset ? [PUBLIC_DIR, DIST_DIR] : [DIST_DIR, PUBLIC_DIR];
  for (const baseDir of searchDirs) {
    const filePath = join(baseDir, path.slice(1));
    const resolved = resolve(filePath);
    if (!resolved.startsWith(baseDir)) continue; // path traversal blocked
    if (existsSync(filePath) && statSync(filePath).isFile()) {
      const ext = extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] ?? "application/octet-stream";
      const file = readFileSync(filePath);
      const headers: Record<string, string> = { "Content-Type": mime };
      if ([".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg", ".woff", ".woff2"].includes(ext)) {
        headers["Cache-Control"] = isMutableAsset
          ? "public, max-age=0, must-revalidate"
          : "public, max-age=31536000, immutable";
      }
      return new Response(file, { headers });
    }
  }

  // SPA fallback — serve index.html for non-API/non-admin routes
  const indexHtml = join(DIST_DIR, "index.html");
  if (!path.startsWith("/api/") && !path.startsWith("/admin") && existsSync(indexHtml)) {
    const file = readFileSync(indexHtml);
    return new Response(file, { headers: { "Content-Type": "text/html" } });
  }

  return new Response("Not found", { status: 404 });
}

// Configure git user for remote server (needed for commit/push on Render)
try {
  try {
    execSync("git config user.email", { cwd: PROJECT_ROOT, stdio: "pipe" });
  } catch {
    execSync('git config user.email "admin@forjaserafim.com.br"', { cwd: PROJECT_ROOT });
    execSync('git config user.name "Serafim Admin"', { cwd: PROJECT_ROOT });
  }
} catch {
  /* git config optional */
}

// Ensure we are on main branch at startup (Render deploys in detached HEAD)
try {
  const branch = execSync("git rev-parse --abbrev-ref HEAD", {
    cwd: PROJECT_ROOT,
    encoding: "utf-8",
    stdio: "pipe",
  }).trim();
  if (branch === "HEAD") {
    console.log("[startup] Detached HEAD detected — switching to main branch");
    try {
      execSync("git fetch origin main", { cwd: PROJECT_ROOT, stdio: "pipe" });
    } catch {
      /* offline */
    }
    try {
      execSync("git checkout -B main origin/main", { cwd: PROJECT_ROOT, stdio: "pipe" });
    } catch {
      execSync("git checkout -B main", { cwd: PROJECT_ROOT, stdio: "pipe" });
    }
    console.log("[startup] Now on main branch");
  }
} catch {
  /* git checkout optional */
}

// Self-heal: detect and repair corrupted JSON files at startup
{
  const DATA_FILES = [
    COLLECTIONS_JSON,
    TESTIMONIALS_JSON,
    SETTINGS_JSON,
    TESTIMONIALS_SETTINGS_JSON,
  ];
  const DEFAULTS: Record<string, string> = {
    [COLLECTIONS_JSON]: "[]",
    [TESTIMONIALS_JSON]: "[]",
    [SETTINGS_JSON]: '{"whatsappUrl":""}',
    [TESTIMONIALS_SETTINGS_JSON]: '{"maxDisplay":9}',
  };

  for (const filePath of DATA_FILES) {
    if (!validateJson(filePath)) {
      console.error(`[startup] CORRUPT DATA detected: ${filePath}`);

      // Try .bak file first (created by git-persist)
      const bakPath = filePath + ".bak";
      if (existsSync(bakPath) && validateJson(bakPath)) {
        copyFileSync(bakPath, filePath);
        console.log(`[startup] Restored from backup: ${bakPath}`);
      } else {
        // Try to strip conflict markers
        try {
          const raw = readFileSync(filePath, "utf-8");
          if (raw.includes("<<<<<<<")) {
            // Keep "ours" side of each conflict (before =======)
            const stripped = raw
              .replace(/^<{7}.*\n/gm, "")
              .replace(/^={7}\n[\s\S]*?^>{7}.*\n/gm, "");
            try {
              JSON.parse(stripped);
              writeFileSync(filePath, stripped, "utf-8");
              console.log(`[startup] Stripped conflict markers from ${filePath}`);
            } catch {
              // Stripped version still invalid, use default
              writeFileSync(filePath, DEFAULTS[filePath] || "[]", "utf-8");
              console.warn(`[startup] Reset to default: ${filePath}`);
            }
          } else {
            // Not conflict markers, just invalid JSON — use default
            writeFileSync(filePath, DEFAULTS[filePath] || "[]", "utf-8");
            console.warn(`[startup] Reset to default: ${filePath}`);
          }
        } catch {
          writeFileSync(filePath, DEFAULTS[filePath] || "[]", "utf-8");
          console.warn(`[startup] Reset to default: ${filePath}`);
        }
      }
    }
  }
}

// One-time cleanup: strip query strings from persisted image paths
{
  const cols = readJson<Collection[]>(COLLECTIONS_JSON);
  let dirty = false;
  for (const col of cols) {
    const cleanImage = col.image.split("?")[0];
    if (cleanImage !== col.image) {
      col.image = cleanImage;
      dirty = true;
    }
    const cleanSamples = col.sampleImages.map((s) => s.split("?")[0]);
    if (JSON.stringify(cleanSamples) !== JSON.stringify(col.sampleImages)) {
      col.sampleImages = cleanSamples;
      dirty = true;
    }
    if (col.tokens) {
      for (const t of col.tokens) {
        const cleanTokenImg = t.image.split("?")[0];
        if (cleanTokenImg !== t.image) {
          t.image = cleanTokenImg;
          dirty = true;
        }
      }
    }
  }
  if (dirty) {
    writeJson(COLLECTIONS_JSON, cols);
    console.log("[startup] Sanitised query strings from collections.json");
  }
}

// Migration: ensure all collections have tokens array
{
  const cols = readJsonSafe<Collection[]>(COLLECTIONS_JSON, []);
  let dirty = false;
  for (const col of cols) {
    if (!Array.isArray(col.tokens)) {
      col.tokens = [];
      dirty = true;
    }
  }
  if (dirty) {
    writeJson(COLLECTIONS_JSON, cols);
    console.log("[startup] Migrated: added missing tokens[] to collections");
  }
}

// Migrate testimonials: add id, status, createdAt, email to existing entries
{
  const testimonials = readJsonSafe<Record<string, unknown>[]>(TESTIMONIALS_JSON, []);
  let dirty = false;
  for (const t of testimonials) {
    if (!t.id) {
      t.id = crypto.randomUUID();
      dirty = true;
    }
    if (!t.status) {
      t.status = "approved";
      dirty = true;
    }
    if (!t.createdAt) {
      t.createdAt = new Date().toISOString();
      dirty = true;
    }
    if (t.email === undefined) {
      t.email = "";
      dirty = true;
    }
  }
  if (dirty) {
    writeJson(TESTIMONIALS_JSON, testimonials);
    console.log("[startup] Migrated: added missing fields to testimonials");
  }
}

// Ensure testimonials-settings.json exists
if (!existsSync(TESTIMONIALS_SETTINGS_JSON)) {
  writeFileSync(
    TESTIMONIALS_SETTINGS_JSON,
    JSON.stringify({ maxDisplay: 9 }, null, 2) + "\n",
    "utf-8",
  );
  console.log("[startup] Created testimonials-settings.json");
}

console.log(`\n  Forja Serafim — Admin Web`);
console.log(`  http://localhost:${PORT}/admin/`);
console.log(
  `  Auth: ${isAuthEnabled() ? `Google OAuth (${ALLOWED_EMAILS.join(", ")})` : "DISABLED (local dev)"}\n`,
);

async function safeHandleRequest(req: Request): Promise<Response> {
  try {
    return await handleRequest(req);
  } catch (err) {
    console.error("[server] Unhandled error:", err);

    if (err instanceof DataCorruptionError) {
      return json(
        {
          error: "Dados corrompidos. O servidor detectou um problema nos arquivos de dados.",
          detail: err.reason,
          file: err.filePath,
          recovery: "Reinicie o servidor para tentar auto-reparo, ou contate o desenvolvedor.",
        },
        503,
        req,
      );
    }

    const msg = err instanceof Error ? err.message : String(err);
    return json({ error: "Erro interno do servidor.", detail: msg }, 500, req);
  }
}

Bun.serve({
  port: PORT,
  fetch: safeHandleRequest,
});
