import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type QuotaKind = "reply" | "analysis";
type Provider = "anthropic" | "deepseek";
type ChatMessage = { role: "user" | "assistant"; content: string };

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const MODELS: Record<Provider, Set<string>> = {
  anthropic: new Set(["claude-sonnet-5-5", "claude-haiku-4-5", "claude-opus-5-5"]),
  deepseek: new Set(["deepseek-flash", "deepseek-v4-pro"]),
};

function jsonResponse(status: number, body: Record<string, unknown>, origin: string | null) {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", ...corsHeaders });
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

function validMessages(value: unknown): value is ChatMessage[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 60
    && value.every((message) =>
      message && typeof message === "object"
      && ["user", "assistant"].includes((message as ChatMessage).role)
      && typeof (message as ChatMessage).content === "string"
      && (message as ChatMessage).content.length <= 24000
    );
}

function validSystem(value: unknown) {
  if (typeof value === "string") return value.length > 0 && value.length <= 60000;
  return Array.isArray(value) && value.length > 0 && value.length <= 12
    && value.every((block) =>
      block && typeof block === "object"
      && (block as { type?: string }).type === "text"
      && typeof (block as { text?: unknown }).text === "string"
      && (block as { text: string }).text.length <= 60000
    );
}

function systemText(system: string | Array<{ type: string; text: string }>) {
  return typeof system === "string" ? system : system.map((block) => block.text).join("\n\n");
}

function tokenUsage(data: Record<string, unknown>, provider: Provider) {
  const usage = data.usage as Record<string, unknown> | undefined;
  if (!usage) return { prompt: 0, completion: 0 };
  return provider === "anthropic"
    ? { prompt: Number(usage.input_tokens) || 0, completion: Number(usage.output_tokens) || 0 }
    : { prompt: Number(usage.prompt_tokens) || 0, completion: Number(usage.completion_tokens) || 0 };
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") || "http://localhost:5173")
    .split(",").map((value) => value.trim()).filter(Boolean);

  if (request.method === "OPTIONS") {
    if (!origin || !allowedOrigins.includes(origin)) return new Response(null, { status: 403 });
    const headers = new Headers(corsHeaders);
    headers.set("Access-Control-Allow-Origin", origin);
    return new Response("ok", { headers });
  }
  if (request.method !== "POST") return jsonResponse(405, { error: "Méthode non autorisée." }, origin);
  if (!origin || !allowedOrigins.includes(origin)) return jsonResponse(403, { error: "Origine non autorisée." }, origin);

  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse(401, { error: "Connecte-toi pour continuer.", code: "AUTH_REQUIRED" }, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    console.error("Configuration Supabase manquante pour ai-chat.");
    return jsonResponse(503, { error: "Le service de conversation n’est pas encore configuré." }, origin);
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: authError } = await authClient.auth.getUser(accessToken);
  const user = userData.user;
  if (authError || !user) return jsonResponse(401, { error: "Session invalide. Reconnecte-toi.", code: "AUTH_REQUIRED" }, origin);

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > 300_000) {
      return jsonResponse(413, { error: "Cette conversation est trop longue pour être envoyée." }, origin);
    }
    input = JSON.parse(raw);
  } catch {
    return jsonResponse(400, { error: "La demande est illisible." }, origin);
  }

  const provider = input.provider as Provider;
  const model = input.model;
  const operation = input.operation as QuotaKind;
  const maxTokens = input.max_tokens;
  if (!MODELS[provider] || typeof model !== "string" || !MODELS[provider].has(model)) {
    return jsonResponse(400, { error: "Le modèle demandé n’est pas autorisé." }, origin);
  }
  if (operation !== "reply" && operation !== "analysis") {
    return jsonResponse(400, { error: "Type de demande invalide." }, origin);
  }
  if (!Number.isInteger(maxTokens) || (maxTokens as number) < 1 || (maxTokens as number) > 8000) {
    return jsonResponse(400, { error: "La taille de réponse demandée n’est pas autorisée." }, origin);
  }
  if (!validSystem(input.system) || !validMessages(input.messages)) {
    return jsonResponse(400, { error: "Le contenu de la conversation n’est pas valide." }, origin);
  }
  if (input.effort !== undefined && !["low", "medium", "high"].includes(String(input.effort))) {
    return jsonResponse(400, { error: "Le niveau de réflexion demandé n’est pas autorisé." }, origin);
  }

  const requestId = crypto.randomUUID();
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: quotaRows, error: quotaError } = await adminClient.rpc("reserve_ai_quota", {
    p_user_id: user.id,
    p_quota_kind: operation,
    p_provider: provider,
    p_model: model,
    p_request_id: requestId,
  });
  if (quotaError) {
    console.error("Réservation du quota impossible.", quotaError.message);
    return jsonResponse(503, { error: "Le compteur de messages est indisponible. Réessaie dans un instant." }, origin);
  }
  const quota = Array.isArray(quotaRows) ? quotaRows[0] : null;
  if (!quota?.allowed) {
    return jsonResponse(429, {
      error: operation === "reply"
        ? "Tu as atteint ta limite de 5 messages aujourd’hui. Réessaie demain."
        : "L’analyse de tes échanges a atteint sa limite pour aujourd’hui.",
      code: "QUOTA_EXCEEDED",
      used: quota?.used ?? 0,
      limit: quota?.quota_limit ?? (operation === "reply" ? 5 : 10),
    }, origin);
  }

  const providerKey = Deno.env.get(provider === "anthropic" ? "ANTHROPIC_API_KEY" : "DEEPSEEK_API_KEY");
  if (!providerKey) {
    await adminClient.rpc("release_ai_quota", { p_request_id: requestId, p_user_id: user.id });
    return jsonResponse(503, { error: "Le service d’IA n’est pas encore configuré pour ce fournisseur." }, origin);
  }

  try {
    let providerResponse: Response;
    if (provider === "anthropic") {
      const body: Record<string, unknown> = {
        model,
        max_tokens: maxTokens,
        system: input.system,
        messages: input.messages,
      };
      if (input.effort && !model.includes("haiku")) body.output_config = { effort: input.effort };
      providerResponse = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": providerKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(body),
      });
    } else {
      const reasoning = model === "deepseek-v4-pro";
      const body = {
        model,
        max_tokens: reasoning ? Math.max(maxTokens as number, 8000) : maxTokens,
        thinking: { type: reasoning ? "enabled" : "disabled" },
        messages: [
          { role: "system", content: systemText(input.system as string | Array<{ type: string; text: string }>) },
          ...(input.messages as ChatMessage[]),
        ],
      };
      providerResponse = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "authorization": `Bearer ${providerKey}`,
        },
        body: JSON.stringify(body),
      });
    }

    const data = await providerResponse.json().catch(() => null);
    if (!providerResponse.ok || !data) {
      await adminClient.rpc("release_ai_quota", { p_request_id: requestId, p_user_id: user.id });
      console.error("Le fournisseur d’IA a refusé une demande.", provider, providerResponse.status);
      return jsonResponse(502, { error: "Le service d’IA ne répond pas correctement. Réessaie dans un instant." }, origin);
    }

    const text = provider === "anthropic"
      ? ((data.content || []) as Array<{ type: string; text?: string }>)
        .filter((item) => item.type === "text").map((item) => item.text || "").join("\n").trim()
      : String(data.choices?.[0]?.message?.content || "").trim();
    if (!text) {
      await adminClient.rpc("release_ai_quota", { p_request_id: requestId, p_user_id: user.id });
      return jsonResponse(502, { error: "Le service d’IA a renvoyé une réponse vide. Réessaie." }, origin);
    }

    const usage = tokenUsage(data, provider);
    const { error: usageError } = await adminClient.rpc("complete_ai_quota", {
      p_request_id: requestId,
      p_user_id: user.id,
      p_prompt_tokens: usage.prompt,
      p_completion_tokens: usage.completion,
    });
    if (usageError) console.error("Enregistrement de la consommation impossible.", usageError.message);
    return jsonResponse(200, { text, used: quota.used, limit: quota.quota_limit }, origin);
  } catch (error) {
    await adminClient.rpc("release_ai_quota", { p_request_id: requestId, p_user_id: user.id });
    console.error("Appel au fournisseur d’IA impossible.", error);
    return jsonResponse(502, { error: "Impossible de joindre le service d’IA. Vérifie ta connexion et réessaie." }, origin);
  }
});
