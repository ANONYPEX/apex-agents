// KALU V0.4.0 — la puerta (Edge Function "brain-mcp") · Notas + Google (Calendar, Drive)
// Sin librerías externas. Cada conexión usa su propia llave (Authorization: Bearer bk_... o x-brain-key).

const VERSION = "0.11.0";
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ZONA = "America/Puerto_Rico";

// Llave interna: primero la nueva (SUPABASE_SECRET_KEYS), si no la de legado.
function llaveInterna(): string {
  try {
    const dict = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const nueva = dict.default ?? Object.values(dict)[0];
    if (typeof nueva === "string" && nueva) return nueva;
  } catch (_) { /* sigue con la de legado */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const SB_KEY = llaveInterna();
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-brain-key, authorization, mcp-protocol-version, mcp-session-id",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const CATEGORIAS = ["Por hacer", "Ideas", "Comprar", "Rutina"];
const ESTADOS = ["pendiente", "en_carrito", "completado", "activo"];
const ABIERTOS = ["pendiente", "en_carrito", "activo"];

const HERRAMIENTAS = [
  {
    name: "anotar_rastreo",
    description:
      "Anota algo que Alejandro quiere traquear fuera de su trabajo: tiempo (minutos u horas, por ejemplo sueño o cocinar), cantidad (repeticiones, sets, huevos) o día cumplido (limpiar la casa, alimentar animales). " +
      "Si el rastreo ya existe, solo anota el registro. Si es nuevo y no dijo si se mide en tiempo, cantidad o día, NO lo asumas: pregúntale una sola vez. La fecha es hoy salvo que diga otra. No pidas permiso: anota.",
    inputSchema: {
      type: "object",
      properties: {
        nombre: { type: "string", description: "Qué traquea, por ejemplo Sueño, Push-ups, Huevos, Limpieza de la casa" },
        medida: { type: "string", enum: ["tiempo", "cantidad", "dia"], description: "Solo si el rastreo es nuevo: tiempo, cantidad o dia (día cumplido)" },
        valor: { type: "number", description: "La cantidad (repeticiones, huevos...). Para tiempo también sirve como minutos." },
        minutos: { type: "number", description: "Duración en minutos (para tiempo; en día cumplido es opcional)" },
        horas: { type: "number", description: "Duración en horas, por ejemplo 7.5 de sueño (se convierte a minutos)" },
        unidad: { type: "string", description: "Unidad de la cantidad, por ejemplo repeticiones, huevos (solo rastreo nuevo)" },
        categoria: { type: "string", description: "Categoría libre, por ejemplo Hogar, Ejercicio, Animales, Sueño (solo rastreo nuevo)" },
        fecha: { type: "string", description: "AAAA-MM-DD; por defecto hoy en Puerto Rico" },
        nota: { type: "string", description: "Comentario opcional" },
      },
      required: ["nombre"],
    },
    permiso: "escribir",
  },
  {
    name: "ver_rastreos",
    description: "Muestra los totales de lo que Alejandro traquea: hoy, últimos 7 días, últimos 30 días y total. Sin nombre muestra todo.",
    inputSchema: {
      type: "object",
      properties: { nombre: { type: "string", description: "Filtra por nombre (opcional)" } },
    },
    permiso: "leer",
  },
  {
    name: "iniciar_cronometro",
    description: "Empieza a medir el tiempo de una actividad de Alejandro (por ejemplo: estudiar, cocinar, caminar). Úsalo cuando diga que empieza algo. No pidas permiso: inicia.",
    inputSchema: {
      type: "object",
      properties: {
        nombre: { type: "string", description: "Qué actividad empieza, por ejemplo Estudiar, Cocinar" },
        categoria: { type: "string", description: "Categoría libre (solo si el rastreo es nuevo)" },
      },
      required: ["nombre"],
    },
    permiso: "escribir",
  },
  {
    name: "parar_cronometro",
    description: "Para el cronómetro de una actividad y anota el tiempo transcurrido como rastreo de tiempo. Si tiene vueltas, devuelve el desglose de cada una. Si solo hay uno corriendo, no hace falta el nombre. Úsalo cuando Alejandro diga que terminó.",
    inputSchema: {
      type: "object",
      properties: {
        nombre: { type: "string", description: "Actividad a parar (opcional si hay solo una corriendo)" },
        nota: { type: "string", description: "Comentario opcional" },
      },
    },
    permiso: "escribir",
  },
  {
    name: "vuelta_cronometro",
    description: "Marca una vuelta (parada intermedia) en un cronómetro que está corriendo, sin pararlo, y dice cuánto tardó desde la vuelta anterior. Úsalo cuando Alejandro diga que terminó una parte de la actividad, por ejemplo 'terminé con los pollos' o 'vuelta'. Si hay un solo cronómetro corriendo no hace falta decir cuál. No pidas permiso: marca.",
    inputSchema: {
      type: "object",
      properties: {
        nombre: { type: "string", description: "Nombre de la vuelta, por ejemplo Pollos, Perra, Tortuga (opcional; si no se dice, se numera)" },
        cronometro: { type: "string", description: "Actividad del cronómetro donde marcar la vuelta (opcional si hay solo uno corriendo)" },
      },
    },
    permiso: "escribir",
  },
  {
    name: "ver_cronometros",
    description: "Muestra qué cronómetros están corriendo ahora, cuánto llevan y sus vueltas.",
    inputSchema: { type: "object", properties: {} },
    permiso: "leer",
  },
  {
    name: "borrar_registro",
    description: "Borra el último registro anotado de un rastreo (para corregir un error de dictado).",
    inputSchema: {
      type: "object",
      properties: { nombre: { type: "string", description: "Nombre del rastreo" } },
      required: ["nombre"],
    },
    permiso: "escribir",
  },

  {
    name: "ver_notas",
    description:
      "Lee la agenda de Kalu (el second brain de Alejandro). Por defecto muestra lo abierto (pendiente, en carrito y rutina). " +
      "Para el historial usa estado 'completado'. Cada nota trae su número (#) para completarla, editarla o borrarla.",
    inputSchema: {
      type: "object",
      properties: {
        categoria: { type: "string", enum: CATEGORIAS, description: "Filtra por categoría (opcional)" },
        estado: {
          type: "string",
          enum: ["abiertos", "pendiente", "en_carrito", "completado", "activo", "todos"],
          description: "Por defecto 'abiertos'. 'completado' = historial. 'todos' = todo.",
        },
        tienda: { type: "string", description: "Filtra compras por tienda, por ejemplo Walmart o El Molino (opcional)" },
        buscar: { type: "string", description: "Palabra o frase a buscar (opcional)" },
        prioridad: { type: "string", enum: ["alta", "media", "baja"], description: "Filtra por prioridad (opcional). Sin filtro, las altas salen primero." },
        limite: { type: "number", description: "Cuántas notas traer (por defecto 50, máximo 200)" },
      },
    },
    permiso: "leer",
  },
  {
    name: "anotar_nota",
    description:
      "Añade algo a la agenda de Kalu: una tarea (Por hacer), una idea (Ideas), algo para comprar (Comprar) o una parte de la rutina (Rutina). " +
      "Para Comprar la tienda es obligatoria (Walmart, El Molino, Amazon...). Si Alejandro no la dijo y no estás seguro de cuál es, pregúntale antes de guardar; si la dijo o es obvia, no preguntes.",
    inputSchema: {
      type: "object",
      properties: {
        contenido: { type: "string", description: "Texto de la nota. Subtareas dentro del mismo texto." },
        categoria: { type: "string", enum: CATEGORIAS, description: "Por defecto 'Por hacer'" },
        tienda: { type: "string", description: "Obligatoria para Comprar: Walmart, El Molino, Amazon, etc." },
        prioridad: { type: "string", enum: ["alta", "media", "baja"], description: "Prioridad: alta si es urgente o importante, baja si no corre prisa, media por defecto." },
      },
      required: ["contenido"],
    },
    permiso: "escribir",
  },
  {
    name: "cambiar_estado",
    description:
      "Marca una o varias notas por su número: 'completado' (hecho o comprado; pasa al historial con la fecha de hoy), " +
      "'en_carrito' (añadido al carrito, aún sin pagar) o 'pendiente' (deshacer).",
    inputSchema: {
      type: "object",
      properties: {
        numeros: { type: "array", items: { type: "number" }, description: "Números (#) de las notas" },
        estado: { type: "string", enum: ["completado", "en_carrito", "pendiente"], description: "Nuevo estado" },
      },
      required: ["numeros", "estado"],
    },
    permiso: "escribir",
  },
  {
    name: "editar_nota",
    description: "Cambia el texto, la categoría o la tienda de una nota por su número (#).",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "number", description: "Número (#) de la nota" },
        contenido: { type: "string", description: "Texto nuevo (opcional)" },
        categoria: { type: "string", enum: CATEGORIAS, description: "Categoría nueva (opcional)" },
        tienda: { type: "string", description: "Tienda nueva (opcional)" },
        prioridad: { type: "string", enum: ["alta", "media", "baja"], description: "Prioridad nueva: alta si es urgente o importante, baja si no corre prisa, media por defecto." },
      },
      required: ["numero"],
    },
    permiso: "escribir",
  },
  {
    name: "borrar_nota",
    description:
      "Borra una nota para siempre por su número (#). Solo si Alejandro pide borrarla; si ya se hizo o se compró, usar cambiar_estado 'completado'.",
    inputSchema: {
      type: "object",
      properties: { numero: { type: "number", description: "Número (#) de la nota" } },
      required: ["numero"],
    },
    permiso: "escribir",
  },
];

// ===== KALU V0.4.0 — Módulo Google (Calendar + Drive). Se inserta antes de function hoy(). =====
const G_ID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const G_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const G_REDIR = SB_URL + "/functions/v1/brain-mcp/google/callback";
const G_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/drive",
  "https://mail.google.com/",
].join(" ");
const G_BS = String.fromCharCode(92);
const G_CRLF = String.fromCharCode(13) + String.fromCharCode(10);
const G_TOK = new Map<string, { t: string; exp: number }>();
const G_CLAVE = Deno.env.get("KALU_CLAVE_CIFRADO") ?? "";
async function gLlave(): Promise<CryptoKey> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(G_CLAVE));
  return await crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function gCifrar(txt: string): Promise<string> {
  if (!G_CLAVE) return txt;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await gLlave(), new TextEncoder().encode(txt)));
  const todo = new Uint8Array(iv.length + ct.length);
  todo.set(iv, 0);
  todo.set(ct, iv.length);
  let s = "";
  for (const b of todo) s += String.fromCharCode(b);
  return "enc1:" + btoa(s);
}
async function gDescifrar(txt: string): Promise<string> {
  if (!txt.startsWith("enc1:")) return txt;
  if (!G_CLAVE) throw new Error("Falta el secreto KALU_CLAVE_CIFRADO.");
  const bin = atob(txt.slice(5));
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  const pl = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12) }, await gLlave(), b.slice(12));
  return new TextDecoder().decode(pl);
}
async function gTokenPlano(etiqueta: string, fila: any): Promise<string> {
  const guardado = String(fila.refresh_token ?? "");
  const plano = await gDescifrar(guardado);
  if (G_CLAVE && !guardado.startsWith("enc1:")) {
    try {
      await rest("kalu_google?etiqueta=eq." + encodeURIComponent(etiqueta), {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ refresh_token: await gCifrar(plano) }),
      });
    } catch (_e) { /* se reintenta en el proximo uso */ }
  }
  return plano;
}

async function gHmac(msg: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(G_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function gEtiqueta(s: unknown): string {
  const t = String(s ?? "").toLowerCase().trim();
  let o = "";
  for (const c of t) if ("abcdefghijklmnopqrstuvwxyz0123456789_-".includes(c)) o += c;
  return o;
}

async function gFilas(): Promise<any[]> {
  const r = await rest("kalu_google?select=etiqueta,email,scopes,actualizado_en&order=etiqueta");
  if (!r.ok) throw new Error("No pude leer kalu_google: " + (await r.text()).slice(0, 200));
  return await r.json();
}

async function gFila(etiqueta: string): Promise<any> {
  const r = await rest("kalu_google?select=etiqueta,email,refresh_token&etiqueta=eq." + encodeURIComponent(etiqueta));
  if (!r.ok) throw new Error("No pude leer kalu_google: " + (await r.text()).slice(0, 200));
  const f = await r.json();
  return f[0];
}

async function gCuenta(args: any): Promise<string> {
  const pedida = gEtiqueta(args.cuenta);
  if (pedida) return pedida;
  const filas = await gFilas();
  if (filas.length === 1) return filas[0].etiqueta;
  if (filas.length === 0) throw new Error("No hay cuentas de Google conectadas. Usa google_conectar.");
  throw new Error("Hay varias cuentas conectadas (" + filas.map((f: any) => f.etiqueta).join(", ") + "). Indica cuenta.");
}

async function gAccess(etiqueta: string): Promise<string> {
  const c = G_TOK.get(etiqueta);
  if (c && c.exp > Date.now() + 60000) return c.t;
  const fila = await gFila(etiqueta);
  if (!fila) throw new Error("La cuenta '" + etiqueta + "' no está conectada. Usa google_conectar.");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: G_ID, client_secret: G_SECRET, refresh_token: await gTokenPlano(etiqueta, fila), grant_type: "refresh_token",
    }),
  });
  const j: any = await r.json();
  if (!r.ok) throw new Error("Google rechazó el acceso de '" + etiqueta + "': " + (j.error_description || j.error) + ". Reconecta con google_conectar.");
  G_TOK.set(etiqueta, { t: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 });
  return j.access_token;
}

async function gApi(etiqueta: string, url: string, init: any = {}): Promise<any> {
  const t = await gAccess(etiqueta);
  const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: "Bearer " + t } });
  if (r.status === 204) return {};
  const txt = await r.text();
  let j: any;
  try { j = JSON.parse(txt); } catch { j = { raw: txt }; }
  if (!r.ok) throw new Error("Google " + r.status + ": " + (j.error?.message || txt.slice(0, 300)));
  return j;
}

async function gTexto(etiqueta: string, url: string): Promise<string> {
  const t = await gAccess(etiqueta);
  const r = await fetch(url, { headers: { Authorization: "Bearer " + t } });
  const txt = await r.text();
  if (!r.ok) throw new Error("Google " + r.status + ": " + txt.slice(0, 300));
  return txt;
}

async function googleCallback(req: Request): Promise<Response> {
  const cab = { "Content-Type": "text/plain; charset=utf-8" };
  try {
    const u = new URL(req.url);
    const err = u.searchParams.get("error");
    if (err) return new Response("Google respondió: " + err, { status: 400, headers: cab });
    const code = u.searchParams.get("code") || "";
    const partes = (u.searchParams.get("state") || "").split(".");
    if (!code || partes.length !== 3) return new Response("Falta código o estado.", { status: 400, headers: cab });
    const firma = await gHmac(partes[0] + "." + partes[1]);
    if (firma !== partes[2]) return new Response("Estado inválido.", { status: 400, headers: cab });
    if (Date.now() > Number(partes[1])) return new Response("El enlace venció (10 min). Pide uno nuevo con google_conectar.", { status: 400, headers: cab });
    const etiqueta = gEtiqueta(partes[0]);
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: G_ID, client_secret: G_SECRET, redirect_uri: G_REDIR, grant_type: "authorization_code",
      }),
    });
    const j: any = await r.json();
    if (!r.ok) return new Response("Google rechazó el código: " + (j.error_description || j.error), { status: 400, headers: cab });
    let refresh = j.refresh_token as string | undefined;
    if (!refresh) {
      const previa = await gFila(etiqueta);
      refresh = previa?.refresh_token ? await gDescifrar(previa.refresh_token) : undefined;
    }
    if (!refresh) return new Response("Google no entregó refresh token. Quita el acceso de Kalu en myaccount.google.com/permissions y repite google_conectar.", { status: 400, headers: cab });
    const ui = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: "Bearer " + j.access_token } });
    const info: any = await ui.json();
    const g = await rest("kalu_google?on_conflict=etiqueta", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        etiqueta, email: info.email ?? null, refresh_token: await gCifrar(refresh), scopes: j.scope ?? null, actualizado_en: new Date().toISOString(),
      }),
    });
    if (!g.ok) return new Response("No pude guardar la cuenta: " + (await g.text()).slice(0, 200), { status: 500, headers: cab });
    G_TOK.delete(etiqueta);
    return new Response("Kalu conectado a " + (info.email ?? "tu cuenta") + " como '" + etiqueta + "'. Ya puedes cerrar esta pestaña.", { status: 200, headers: cab });
  } catch (e) {
    return new Response("Error: " + (e as Error).message, { status: 500, headers: cab });
  }
}

// ---- fechas (Puerto Rico es UTC-4 fijo, sin horario de verano) ----
function gSumarMin(local: string, min: number): string {
  const y = Number(local.slice(0, 4)), mo = Number(local.slice(5, 7)), d = Number(local.slice(8, 10));
  const h = Number(local.slice(11, 13)) || 0, mi = Number(local.slice(14, 16)) || 0;
  return new Date(Date.UTC(y, mo - 1, d, h, mi) + min * 60000).toISOString().slice(0, 19);
}
function gHoyLocal(): string {
  return new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
}
function gRFC(s: string, finDia: boolean): string {
  if (s.length === 10) return s + (finDia ? "T23:59:59" : "T00:00:00") + "-04:00";
  const tieneZona = s.endsWith("Z") || s.slice(10).includes("+") || s.slice(11).includes("-");
  if (tieneZona) return s;
  return (s.length === 16 ? s + ":00" : s) + "-04:00";
}
function gLineaEvento(e: any): string {
  const ini = e.start?.dateTime || e.start?.date || "?";
  const fin = e.end?.dateTime || e.end?.date || "";
  return "- " + ini + " → " + fin + " | " + (e.summary || "(sin título)") + (e.location ? " | " + e.location : "") + " | id:" + e.id;
}
function gEscDrive(s: string): string {
  return s.split("'").join(G_BS + "'");
}
function gLineaArchivo(f: any): string {
  const tipo = String(f.mimeType || "").replace("application/vnd.google-apps.", "g:");
  return "- " + f.name + " | " + tipo + " | mod:" + (f.modifiedTime || "") + " | id:" + f.id + (f.webViewLink ? " | " + f.webViewLink : "");
}
async function gSubir(etiqueta: string, metodo: string, url: string, meta: any, contenido: string, tipoContenido: string): Promise<any> {
  const b = "kalu" + Date.now();
  const cuerpo =
    "--" + b + G_CRLF + "Content-Type: application/json; charset=UTF-8" + G_CRLF + G_CRLF + JSON.stringify(meta) + G_CRLF +
    "--" + b + G_CRLF + "Content-Type: " + tipoContenido + G_CRLF + G_CRLF + contenido + G_CRLF + "--" + b + "--";
  return await gApi(etiqueta, url, { method: metodo, headers: { "Content-Type": "multipart/related; boundary=" + b }, body: cuerpo });
}

const G_DRIVE = "https://www.googleapis.com/drive/v3/files";
const G_UP = "https://www.googleapis.com/upload/drive/v3/files";
const G_CAL = "https://www.googleapis.com/calendar/v3/calendars/";
const G_CAMPOS = "id,name,mimeType,modifiedTime,parents,webViewLink,trashed,capabilities(canEdit,canTrash)";

const G_CUENTA_PROP = { type: "string", description: "Etiqueta de la cuenta (ej. mesharis, personal). Opcional si hay una sola conectada." };

(HERRAMIENTAS as any[]).push(
  {
    name: "google_conectar",
    description: "Genera el enlace para conectar una cuenta de Google (Calendar, Drive y Gmail) a Kalu. Alejandro abre el enlace y acepta.",
    inputSchema: { type: "object", properties: { cuenta: { type: "string", description: "Etiqueta corta para la cuenta, ej. mesharis o personal" } }, required: ["cuenta"] },
    permiso: "escribir",
  },
  {
    name: "google_cuentas",
    description: "Lista las cuentas de Google conectadas a Kalu.",
    inputSchema: { type: "object", properties: {} },
    permiso: "leer",
  },
  {
    name: "google_calendarios",
    description: "Lista los calendarios de una cuenta de Google.",
    inputSchema: { type: "object", properties: { cuenta: G_CUENTA_PROP } },
    permiso: "leer",
  },
  {
    name: "google_eventos",
    description: "Lee eventos de Google Calendar. Por defecto: hoy y los próximos 7 días del calendario principal.",
    inputSchema: {
      type: "object",
      properties: {
        cuenta: G_CUENTA_PROP,
        calendario: { type: "string", description: "ID del calendario (por defecto primary)" },
        desde: { type: "string", description: "YYYY-MM-DD o YYYY-MM-DDTHH:MM (hora de Puerto Rico)" },
        hasta: { type: "string", description: "YYYY-MM-DD o YYYY-MM-DDTHH:MM. Con solo fecha incluye todo ese día" },
        buscar: { type: "string", description: "Texto a buscar en los eventos (opcional)" },
        limite: { type: "number", description: "Máximo de eventos (por defecto 50)" },
      },
    },
    permiso: "leer",
  },
  {
    name: "google_evento_crear",
    description: "Crea un evento. Si inicio es solo fecha (YYYY-MM-DD) es de todo el día. Hora de Puerto Rico. Sin fin, dura 1 hora.",
    inputSchema: {
      type: "object",
      properties: {
        cuenta: G_CUENTA_PROP,
        calendario: { type: "string" },
        titulo: { type: "string" },
        inicio: { type: "string", description: "YYYY-MM-DD o YYYY-MM-DDTHH:MM" },
        fin: { type: "string", description: "Opcional. En eventos de todo el día es la fecha final exclusiva" },
        descripcion: { type: "string" },
        lugar: { type: "string" },
        invitados: { type: "array", items: { type: "string" }, description: "Correos a invitar (opcional)" },
      },
      required: ["titulo", "inicio"],
    },
    permiso: "escribir",
  },
  {
    name: "google_evento_editar",
    description: "Edita o mueve un evento. Si cambias inicio sin fin, conserva la duración original.",
    inputSchema: {
      type: "object",
      properties: {
        cuenta: G_CUENTA_PROP,
        calendario: { type: "string" },
        evento_id: { type: "string" },
        titulo: { type: "string" },
        inicio: { type: "string" },
        fin: { type: "string" },
        descripcion: { type: "string" },
        lugar: { type: "string" },
      },
      required: ["evento_id"],
    },
    permiso: "escribir",
  },
  {
    name: "google_evento_borrar",
    description: "Borra un evento. Primero llámalo sin confirmado para ver qué se borra; pide confirmación a Alejandro y luego llámalo con confirmado true.",
    inputSchema: {
      type: "object",
      properties: { cuenta: G_CUENTA_PROP, calendario: { type: "string" }, evento_id: { type: "string" }, confirmado: { type: "boolean" } },
      required: ["evento_id"],
    },
    permiso: "escribir",
  },
  {
    name: "drive_buscar",
    description: "Busca archivos en Google Drive por nombre o contenido. También acepta una consulta avanzada de Drive.",
    inputSchema: {
      type: "object",
      properties: {
        cuenta: G_CUENTA_PROP,
        texto: { type: "string", description: "Texto a buscar en nombre o contenido" },
        carpeta_id: { type: "string", description: "Limita a una carpeta (opcional)" },
        consulta: { type: "string", description: "Consulta avanzada del parámetro q de Drive (opcional)" },
        limite: { type: "number" },
      },
    },
    permiso: "leer",
  },
  {
    name: "drive_leer",
    description: "Lee un archivo de Drive. Docs y Slides como texto, Sheets como CSV (primera hoja), archivos de texto tal cual.",
    inputSchema: {
      type: "object",
      properties: { cuenta: G_CUENTA_PROP, archivo_id: { type: "string" }, max_caracteres: { type: "number", description: "Por defecto 60000" } },
      required: ["archivo_id"],
    },
    permiso: "leer",
  },
  {
    name: "drive_crear",
    description: "Crea un archivo o carpeta en Drive. Tipos: documento (Google Doc), hoja (Google Sheet desde CSV), texto, carpeta.",
    inputSchema: {
      type: "object",
      properties: {
        cuenta: G_CUENTA_PROP,
        nombre: { type: "string" },
        tipo: { type: "string", enum: ["documento", "hoja", "texto", "carpeta"] },
        contenido: { type: "string", description: "Texto del documento, o CSV para una hoja" },
        carpeta_id: { type: "string" },
      },
      required: ["nombre", "tipo"],
    },
    permiso: "escribir",
  },
  {
    name: "drive_editar",
    description: "Renombra, mueve o reemplaza el contenido de un archivo. Reemplazar contenido borra el formato anterior; confirma con Alejandro antes.",
    inputSchema: {
      type: "object",
      properties: {
        cuenta: G_CUENTA_PROP,
        archivo_id: { type: "string" },
        nombre: { type: "string" },
        mover_a_carpeta_id: { type: "string" },
        contenido: { type: "string", description: "Reemplaza TODO el contenido (texto, o CSV en hojas)" },
      },
      required: ["archivo_id"],
    },
    permiso: "escribir",
  },
  {
    name: "drive_papelera",
    description: "Manda un archivo a la papelera (reversible) o lo restaura. El borrado definitivo exige eliminar_definitivo y confirmado true.",
    inputSchema: {
      type: "object",
      properties: {
        cuenta: G_CUENTA_PROP,
        archivo_id: { type: "string" },
        restaurar: { type: "boolean" },
        eliminar_definitivo: { type: "boolean" },
        confirmado: { type: "boolean" },
      },
      required: ["archivo_id"],
    },
    permiso: "escribir",
  },
);

(HERRAMIENTAS as any[]).push({
  name: "google_reconectar",
  description: "Devuelve solo el enlace para reconectar una cuenta de Google ya conectada (lo usa la app de Kalu). Para cuentas nuevas usa google_conectar.",
  inputSchema: { type: "object", properties: { cuenta: { type: "string", description: "Etiqueta de la cuenta ya conectada" } }, required: ["cuenta"] },
  permiso: "leer",
});
async function ejecutarGoogle(nombre: string, args: any) {
  try {
    if (!G_ID || !G_SECRET) return texto("Faltan los secretos GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET en la función.", true);

    if (nombre === "google_reconectar") {
      const et = gEtiqueta(args.cuenta);
      const fila = et ? await gFila(et) : null;
      if (!fila) return texto("Esa cuenta no esta conectada. Usa google_conectar.", true);
      const cuerpo = et + "." + (Date.now() + 10 * 60 * 1000);
      const estado = cuerpo + "." + (await gHmac(cuerpo));
      const p = new URLSearchParams({
        client_id: G_ID, redirect_uri: G_REDIR, response_type: "code", scope: G_SCOPES,
        access_type: "offline", prompt: "consent", include_granted_scopes: "true", state: estado,
      });
      if (fila.email) p.set("login_hint", fila.email);
      return texto("https://accounts.google.com/o/oauth2/v2/auth?" + p.toString());
    }
    if (nombre === "google_conectar") {
      const et = gEtiqueta(args.cuenta);
      if (!et) return texto("Indica una etiqueta de cuenta (letras y números), ej. mesharis.", true);
      const cuerpo = et + "." + (Date.now() + 10 * 60 * 1000);
      const estado = cuerpo + "." + (await gHmac(cuerpo));
      const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
        client_id: G_ID, redirect_uri: G_REDIR, response_type: "code", scope: G_SCOPES,
        access_type: "offline", prompt: "consent", include_granted_scopes: "true", state: estado,
      }).toString();
      return texto("Abre este enlace con la cuenta de Google que quieres conectar como '" + et + "' (vence en 10 min):" + G_CRLF + url);
    }

    if (nombre === "google_cuentas") {
      const f = await gFilas();
      if (!f.length) return texto("No hay cuentas de Google conectadas todavía.");
      return texto(f.map((x: any) => "- " + x.etiqueta + " | " + (x.email ?? "?") + " | actualizado " + x.actualizado_en).join(G_CRLF));
    }

    const cuenta = await gCuenta(args);

    if (nombre === "google_calendarios") {
      const j = await gApi(cuenta, "https://www.googleapis.com/calendar/v3/users/me/calendarList");
      return texto((j.items ?? []).map((c: any) => "- " + c.summary + " | " + c.accessRole + " | id:" + c.id).join(G_CRLF) || "Sin calendarios.");
    }

    if (nombre === "google_eventos") {
      const cal = String(args.calendario || "primary");
      const desde = String(args.desde || gHoyLocal());
      const hasta = String(args.hasta || gSumarMin(gHoyLocal() + "T00:00", 7 * 24 * 60).slice(0, 10));
      const p: Record<string, string> = {
        timeMin: gRFC(desde, false), timeMax: gRFC(hasta, true), singleEvents: "true", orderBy: "startTime",
        maxResults: String(Math.min(Math.max(Number(args.limite) || 50, 1), 250)), timeZone: ZONA,
      };
      if (args.buscar) p.q = String(args.buscar);
      const j = await gApi(cuenta, G_CAL + encodeURIComponent(cal) + "/events?" + new URLSearchParams(p).toString());
      const items = j.items ?? [];
      return texto(items.length ? items.map(gLineaEvento).join(G_CRLF) : "No hay eventos en ese rango (" + desde + " a " + hasta + ").");
    }

    if (nombre === "google_evento_crear") {
      const cal = String(args.calendario || "primary");
      const ini = String(args.inicio);
      const todoDia = ini.length === 10;
      const cuerpo: any = { summary: String(args.titulo) };
      if (todoDia) {
        cuerpo.start = { date: ini };
        cuerpo.end = { date: args.fin ? String(args.fin) : gSumarMin(ini + "T00:00", 24 * 60).slice(0, 10) };
      } else {
        const i = ini.length === 16 ? ini + ":00" : ini;
        const f = args.fin ? String(args.fin) : gSumarMin(i, 60);
        cuerpo.start = { dateTime: i, timeZone: ZONA };
        cuerpo.end = { dateTime: f.length === 16 ? f + ":00" : f, timeZone: ZONA };
      }
      if (args.descripcion) cuerpo.description = String(args.descripcion);
      if (args.lugar) cuerpo.location = String(args.lugar);
      if (Array.isArray(args.invitados) && args.invitados.length) cuerpo.attendees = args.invitados.map((e: string) => ({ email: e }));
      const j = await gApi(cuenta, G_CAL + encodeURIComponent(cal) + "/events?sendUpdates=none", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      return texto("Evento creado: " + gLineaEvento(j));
    }

    if (nombre === "google_evento_editar") {
      const cal = String(args.calendario || "primary");
      const id = String(args.evento_id);
      const url = G_CAL + encodeURIComponent(cal) + "/events/" + encodeURIComponent(id);
      const cambios: any = {};
      if (args.titulo) cambios.summary = String(args.titulo);
      if (args.descripcion !== undefined) cambios.description = String(args.descripcion);
      if (args.lugar !== undefined) cambios.location = String(args.lugar);
      if (args.inicio) {
        const ini = String(args.inicio);
        if (ini.length === 10) {
          cambios.start = { date: ini };
          cambios.end = { date: args.fin ? String(args.fin) : gSumarMin(ini + "T00:00", 24 * 60).slice(0, 10) };
        } else {
          const i = ini.length === 16 ? ini + ":00" : ini;
          let f = args.fin ? String(args.fin) : "";
          if (!f) {
            const ex = await gApi(cuenta, url);
            const a = ex.start?.dateTime, b = ex.end?.dateTime;
            const dur = a && b ? Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000) : 60;
            f = gSumarMin(i, dur);
          }
          cambios.start = { dateTime: i, timeZone: ZONA };
          cambios.end = { dateTime: f.length === 16 ? f + ":00" : f, timeZone: ZONA };
        }
      } else if (args.fin) {
        const f = String(args.fin);
        cambios.end = { dateTime: f.length === 16 ? f + ":00" : f, timeZone: ZONA };
      }
      if (!Object.keys(cambios).length) return texto("No indicaste ningún cambio.", true);
      const j = await gApi(cuenta, url + "?sendUpdates=none", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cambios) });
      return texto("Evento actualizado: " + gLineaEvento(j));
    }

    if (nombre === "google_evento_borrar") {
      const cal = String(args.calendario || "primary");
      const url = G_CAL + encodeURIComponent(cal) + "/events/" + encodeURIComponent(String(args.evento_id));
      const ex = await gApi(cuenta, url);
      if (args.confirmado !== true) {
        return texto("Se borraría este evento: " + gLineaEvento(ex) + G_CRLF + "Pide confirmación a Alejandro y vuelve a llamar con confirmado true.");
      }
      await gApi(cuenta, url + "?sendUpdates=none", { method: "DELETE" });
      return texto("Evento borrado: " + (ex.summary || "(sin título)") + " (" + (ex.start?.dateTime || ex.start?.date) + ")");
    }

    if (nombre === "drive_buscar") {
      const q: string[] = ["trashed=false"];
      if (args.texto) {
        const t = gEscDrive(String(args.texto));
        q.push("(name contains '" + t + "' or fullText contains '" + t + "')");
      }
      if (args.carpeta_id) q.push("'" + gEscDrive(String(args.carpeta_id)) + "' in parents");
      if (args.consulta) q.push("(" + String(args.consulta) + ")");
      const p = new URLSearchParams({
        q: q.join(" and "), pageSize: String(Math.min(Math.max(Number(args.limite) || 25, 1), 100)),
        fields: "files(" + G_CAMPOS + ")", orderBy: "modifiedTime desc", supportsAllDrives: "true", includeItemsFromAllDrives: "true",
      });
      const j = await gApi(cuenta, G_DRIVE + "?" + p.toString());
      return texto((j.files ?? []).map(gLineaArchivo).join(G_CRLF) || "Sin resultados.");
    }

    if (nombre === "drive_leer") {
      const id = String(args.archivo_id);
      const meta = await gApi(cuenta, G_DRIVE + "/" + encodeURIComponent(id) + "?supportsAllDrives=true&fields=" + G_CAMPOS);
      const mt = String(meta.mimeType);
      let t = "";
      if (mt === "application/vnd.google-apps.spreadsheet") t = await gTexto(cuenta, G_DRIVE + "/" + id + "/export?mimeType=text/csv");
      else if (mt.startsWith("application/vnd.google-apps.")) {
        if (mt.endsWith(".folder")) return texto("Es una carpeta. Usa drive_buscar con carpeta_id.");
        t = await gTexto(cuenta, G_DRIVE + "/" + id + "/export?mimeType=text/plain");
      } else if (mt.startsWith("text/") || mt === "application/json" || mt === "application/xml") {
        t = await gTexto(cuenta, G_DRIVE + "/" + id + "?alt=media&supportsAllDrives=true");
      } else return texto("Archivo binario (" + mt + "), no se puede leer como texto. Enlace: " + (meta.webViewLink ?? ""));
      const max = Math.max(Number(args.max_caracteres) || 60000, 1000);
      const corto = t.length > max ? t.slice(0, max) + G_CRLF + "[Cortado: " + t.length + " caracteres en total]" : t;
      return texto(meta.name + " (" + mt + ")" + G_CRLF + corto);
    }

    if (nombre === "drive_crear") {
      const tipo = String(args.tipo);
      const meta: any = { name: String(args.nombre) };
      if (args.carpeta_id) meta.parents = [String(args.carpeta_id)];
      const campos = "?supportsAllDrives=true&fields=" + G_CAMPOS;
      let j: any;
      if (tipo === "carpeta") {
        meta.mimeType = "application/vnd.google-apps.folder";
        j = await gApi(cuenta, G_DRIVE + campos, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(meta) });
      } else if (tipo === "documento") {
        meta.mimeType = "application/vnd.google-apps.document";
        j = await gSubir(cuenta, "POST", G_UP + "?uploadType=multipart&supportsAllDrives=true&fields=" + G_CAMPOS, meta, String(args.contenido ?? ""), "text/plain");
      } else if (tipo === "hoja") {
        meta.mimeType = "application/vnd.google-apps.spreadsheet";
        j = await gSubir(cuenta, "POST", G_UP + "?uploadType=multipart&supportsAllDrives=true&fields=" + G_CAMPOS, meta, String(args.contenido ?? ""), "text/csv");
      } else if (tipo === "texto") {
        meta.mimeType = "text/plain";
        j = await gSubir(cuenta, "POST", G_UP + "?uploadType=multipart&supportsAllDrives=true&fields=" + G_CAMPOS, meta, String(args.contenido ?? ""), "text/plain");
      } else return texto("Tipo desconocido: " + tipo, true);
      return texto("Creado: " + gLineaArchivo(j));
    }

    if (nombre === "drive_editar") {
      const id = String(args.archivo_id);
      const base = G_DRIVE + "/" + encodeURIComponent(id);
      const actual = await gApi(cuenta, base + "?supportsAllDrives=true&fields=" + G_CAMPOS);
      if (args.nombre || args.mover_a_carpeta_id) {
        const p = new URLSearchParams({ supportsAllDrives: "true", fields: G_CAMPOS });
        if (args.mover_a_carpeta_id) {
          p.set("addParents", String(args.mover_a_carpeta_id));
          if (actual.parents?.length) p.set("removeParents", actual.parents.join(","));
        }
        await gApi(cuenta, base + "?" + p.toString(), {
          method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(args.nombre ? { name: String(args.nombre) } : {}),
        });
      }
      if (args.contenido !== undefined) {
        const mt = String(actual.mimeType);
        const tipoMedia = mt === "application/vnd.google-apps.spreadsheet" ? "text/csv" : "text/plain";
        await gApi(cuenta, G_UP + "/" + encodeURIComponent(id) + "?uploadType=media&supportsAllDrives=true", {
          method: "PATCH", headers: { "Content-Type": tipoMedia }, body: String(args.contenido),
        });
      }
      const fin = await gApi(cuenta, base + "?supportsAllDrives=true&fields=" + G_CAMPOS);
      return texto("Actualizado: " + gLineaArchivo(fin));
    }

    if (nombre === "drive_papelera") {
      const id = String(args.archivo_id);
      const base = G_DRIVE + "/" + encodeURIComponent(id);
      const actual = await gApi(cuenta, base + "?supportsAllDrives=true&fields=" + G_CAMPOS);
      if (args.eliminar_definitivo === true) {
        if (args.confirmado !== true) return texto("Borrado DEFINITIVO de: " + gLineaArchivo(actual) + G_CRLF + "No se puede deshacer. Pide confirmación a Alejandro y repite con confirmado true.");
        await gApi(cuenta, base + "?supportsAllDrives=true", { method: "DELETE" });
        return texto("Eliminado definitivamente: " + actual.name);
      }
      const papelera = args.restaurar === true ? false : true;
      const j = await gApi(cuenta, base + "?supportsAllDrives=true&fields=" + G_CAMPOS, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: papelera }),
      });
      return texto((papelera ? "Enviado a la papelera: " : "Restaurado: ") + j.name);
    }

    return texto("Herramienta de Google desconocida: " + nombre, true);
  } catch (e) {
    return texto("Error de Google: " + (e as Error).message, true);
  }
}
// ===== fin módulo Google =====

function normaClave(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
}
function fmtSeg(seg: number): string {
  const s = Math.max(0, Math.round(seg));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return r + " s";
  return r === 0 ? m + " min" : m + " min " + r + " s";
}
function sumarDias(f: string, n: number): string {
  const d = new Date(f + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
async function datosRastreos(): Promise<any[]> {
  const h = hoy();
  const desde = sumarDias(h, -29);
  const ini7 = sumarDias(h, -6);
  const r1 = await rest("kalu_rastreos?select=id,clave,nombre,categoria,medida,unidad&order=nombre");
  const rs: any[] = r1.ok ? await r1.json() : [];
  const r2 = await rest("kalu_registros?select=id,rastreo_id,fecha,valor,minutos,nota,creado_en&order=fecha.desc,id.desc&limit=5000");
  const regs: any[] = r2.ok ? await r2.json() : [];
  return rs.map((x: any) => {
    const mios = regs.filter((g: any) => g.rastreo_id === x.id);
    const dias = (fn: (g: any) => boolean) => new Set(mios.filter(fn).map((g: any) => g.fecha)).size;
    const val = (g: any) => x.medida === "tiempo" ? Number(g.minutos ?? 0) : Number(g.valor ?? 0);
    const suma = (fn: (g: any) => boolean) => x.medida === "dia" ? dias(fn) : mios.filter(fn).reduce((a: number, g: any) => a + val(g), 0);
    return {
      id: x.id, nombre: x.nombre, categoria: x.categoria, medida: x.medida, unidad: x.unidad,
      hoy: suma((g: any) => g.fecha === h), sem: suma((g: any) => g.fecha >= ini7), mes: suma((g: any) => g.fecha >= desde), todo: suma(() => true),
      dias_sem: dias((g: any) => g.fecha >= ini7), dias_mes: dias((g: any) => g.fecha >= desde), dias_todo: dias(() => true),
      ultimo: mios.length ? mios[0].fecha : null, n: mios.length,
    };
  });
}
function fmtRastreo(x: any, v: number): string {
  if (x.medida === "tiempo") { const hh = Math.floor(v / 60), mm = Math.round(v % 60); return hh ? (hh + " h " + mm + " min") : (mm + " min"); }
  if (x.medida === "dia") return v + (v === 1 ? " día" : " días");
  return v + " " + (x.unidad || "unidades");
}

function hoy(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: ZONA });
}

async function sha256hex(texto: string): Promise<string> {
  const datos = new TextEncoder().encode(texto);
  const huella = await crypto.subtle.digest("SHA-256", datos);
  return Array.from(new Uint8Array(huella))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function rest(ruta: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${SB_URL}/rest/v1/${ruta}`, {
    ...init,
    headers: {
      apikey: SB_KEY,
      ...(SB_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SB_KEY}` }),
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

type Llave = { id: string; nombre: string; permisos: string[] };

function limpiarLlave(v: string): string {
  return v.trim().replace(/^bearer\s+/i, "").replace(/^["'`]+|["'`]+$/g, "").trim();
}

async function autenticar(req: Request): Promise<Llave | null> {
  let llave = limpiarLlave(req.headers.get("x-brain-key") ?? "");
  if (!llave) llave = limpiarLlave(req.headers.get("authorization") ?? "");
  if (!llave.startsWith("bk_")) {
    console.log("Llave con formato inesperado", { largo: llave.length });
    return null;
  }
  const huella = await sha256hex(llave);
  const r = await rest(
    `brain_api_keys?key_hash=eq.${huella}&revocada_en=is.null&select=id,nombre,permisos&limit=1`,
  );
  if (!r.ok) {
    console.error("Error buscando llave", r.status, await r.text());
    return null;
  }
  const filas = await r.json();
  if (!filas.length) console.log("Llave no registrada o revocada", { largo: llave.length });
  return filas.length ? filas[0] : null;
}

async function registrarUso(llave: Llave, accion: string) {
  try {
    await rest("brain_uso_llaves", {
      method: "POST",
      body: JSON.stringify({ llave_id: llave.id, accion }),
    });
    await rest(`brain_api_keys?id=eq.${llave.id}`, {
      method: "PATCH",
      body: JSON.stringify({ ultimo_uso: new Date().toISOString() }),
    });
  } catch (e) {
    console.error("No se pudo registrar el uso", e);
  }
}

function texto(t: string, esError = false) {
  return { content: [{ type: "text", text: t }], ...(esError ? { isError: true } : {}) };
}

type Nota = {
  numero: number;
  contenido: string;
  categoria: string;
  estado: string;
  tienda: string | null;
  prioridad: number;
  fecha_anadida: string;
  fecha_completada: string | null;
};
const COLUMNAS = "numero,contenido,categoria,estado,tienda,fecha_anadida,fecha_completada,prioridad";

function linea(n: Nota): string {
  const partes = [n.categoria];
  if (n.tienda) partes.push(n.tienda);
  if (n.prioridad === 1) partes.push("PRIORIDAD ALTA");
  else if (n.prioridad === 3) partes.push("prioridad baja");
  if (n.estado !== "pendiente") partes.push(n.estado.replace("_", " "));
  let fechas = n.categoria === "Rutina" ? "" : ` (añadido ${n.fecha_anadida}`;
  if (fechas && n.fecha_completada) fechas += `, completado ${n.fecha_completada}`;
  if (fechas) fechas += ")";
  return `#${n.numero} [${partes.join(" · ")}] ${n.contenido}${fechas}`;
}

function prioNum(v: unknown): number {
  if (typeof v === "number" && [1, 2, 3].includes(v)) return v;
  const s = String(v ?? "").toLowerCase().trim();
  if (["1", "alta", "urgente", "importante"].includes(s)) return 1;
  if (["2", "media", "normal"].includes(s)) return 2;
  if (["3", "baja", "no urgente"].includes(s)) return 3;
  return 0;
}

function enteros(v: unknown): number[] {
  const lista = Array.isArray(v) ? v : [v];
  return lista.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0);
}

function texto_o(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

async function ejecutarHerramienta(nombre: string, args: Record<string, unknown>, llave: Llave) {
  const def = HERRAMIENTAS.find((h) => h.name === nombre);
  if (!def) return texto(`No existe la herramienta ${nombre}`, true);
  if (!llave.permisos.includes(def.permiso)) {
    return texto(`Esta llave (${llave.nombre}) no tiene permiso de ${def.permiso}`, true);
  }
  if (nombre.startsWith("google_") || nombre.startsWith("drive_")) return await ejecutarGoogle(nombre, args);

  if (nombre === "ver_notas") {
    const limite = Math.min(Math.max(Number(args.limite) || 50, 1), 200);
    const estado = texto_o(args.estado) || "abiertos";
    let ruta = `notas?select=${COLUMNAS}&limit=${limite}`;
    if (estado === "abiertos") ruta += `&estado=in.(${ABIERTOS.join(",")})`;
    else if (estado !== "todos") {
      if (!ESTADOS.includes(estado)) return texto(`Estado desconocido: ${estado}`, true);
      ruta += `&estado=eq.${estado}`;
    }
    const categoria = texto_o(args.categoria);
    if (categoria) ruta += `&categoria=eq.${encodeURIComponent(categoria)}`;
    const tienda = texto_o(args.tienda);
    if (tienda) ruta += `&tienda=ilike.${encodeURIComponent(tienda)}`;
    const buscar = texto_o(args.buscar);
  const prioFiltro = prioNum(args.prioridad);
  if (prioFiltro) ruta += `&prioridad=eq.${prioFiltro}`;
    if (buscar) ruta += `&contenido=ilike.*${encodeURIComponent(buscar)}*`;
    ruta += estado === "completado"
      ? "&order=fecha_completada.desc,numero.desc"
      : "&order=prioridad.asc,categoria.asc,fecha_anadida.asc,numero.asc";
    const r = await rest(ruta);
    if (!r.ok) return texto(`Error leyendo notas (${r.status})`, true);
    const filas: Nota[] = await r.json();
    if (!filas.length) return texto("No hay notas con esos filtros.");
    return texto(`${filas.length} nota(s):\n` + filas.map(linea).join("\n"));
  }

  if (nombre === "anotar_nota") {
    const contenido = texto_o(args.contenido);
    if (!contenido) return texto("Falta el contenido de la nota", true);
    const categoria = texto_o(args.categoria) || "Por hacer";
    if (!CATEGORIAS.includes(categoria)) {
      return texto(`Categoría desconocida: ${categoria}. Usa: ${CATEGORIAS.join(", ")}`, true);
    }
    const fila: Record<string, unknown> = {
      contenido,
      categoria,
      origen: llave.nombre,
      estado: categoria === "Rutina" ? "activo" : "pendiente",
      fecha_anadida: hoy(),
    prioridad: prioNum(args.prioridad) || 2,
    };
    if (categoria === "Comprar") {
      const tiendaDicha = texto_o(args.tienda);
      if (!tiendaDicha) {
        return texto("Falta la tienda de esta compra. Pregúntale a Alejandro en qué tienda (Walmart, El Molino, Amazon...) y vuelve a anotarla con la tienda.", true);
      }
      fila.tienda = tiendaDicha;
    }
    const r = await rest("notas", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(fila),
    });
    if (!r.ok) return texto(`Error guardando la nota (${r.status})`, true);
    const [n] = await r.json();
    return texto(`Guardada: ${linea(n)}`);
  }

  if (nombre === "cambiar_estado") {
    const numeros = enteros(args.numeros);
    const estado = texto_o(args.estado);
    if (!numeros.length) return texto("Faltan los números de las notas", true);
    if (!["completado", "en_carrito", "pendiente"].includes(estado)) {
      return texto(`Estado no permitido: ${estado}`, true);
    }
    const cambios: Record<string, unknown> = {
      estado,
      fecha_completada: estado === "completado" ? hoy() : null,
    };
    const r = await rest(`notas?numero=in.(${numeros.join(",")})&select=${COLUMNAS}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(cambios),
    });
    if (!r.ok) return texto(`Error cambiando el estado (${r.status})`, true);
    const filas: Nota[] = await r.json();
    const hechos = new Set(filas.map((f) => f.numero));
    const faltan = numeros.filter((x) => !hechos.has(x));
    let msg = filas.length ? `Actualizada(s):\n${filas.map(linea).join("\n")}` : "Ninguna nota cambió.";
    if (faltan.length) msg += `\nNo existen: #${faltan.join(", #")}`;
    return texto(msg, filas.length === 0);
  }

  if (nombre === "editar_nota") {
    const [numero] = enteros(args.numero);
    if (!numero) return texto("Falta el número de la nota", true);
    const cambios: Record<string, unknown> = {};
    const contenido = texto_o(args.contenido);
    if (contenido) cambios.contenido = contenido;
    const categoria = texto_o(args.categoria);
    if (categoria) {
      if (!CATEGORIAS.includes(categoria)) return texto(`Categoría desconocida: ${categoria}`, true);
      cambios.categoria = categoria;
      if (categoria === "Rutina") cambios.estado = "activo";
    }
    const tienda = texto_o(args.tienda);
    if (tienda) cambios.tienda = tienda;
  const prioNueva = prioNum(args.prioridad);
  if (prioNueva) cambios.prioridad = prioNueva;
    if (!Object.keys(cambios).length) return texto("No hay nada que cambiar", true);
    const r = await rest(`notas?numero=eq.${numero}&select=${COLUMNAS}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(cambios),
    });
    if (!r.ok) return texto(`Error editando la nota (${r.status})`, true);
    const filas: Nota[] = await r.json();
    if (!filas.length) return texto(`No existe la nota #${numero}`, true);
    return texto(`Editada: ${linea(filas[0])}`);
  }

  if (nombre === "borrar_nota") {
    const [numero] = enteros(args.numero);
    if (!numero) return texto("Falta el número de la nota", true);
    const r = await rest(`notas?numero=eq.${numero}&select=${COLUMNAS}`, {
      method: "DELETE",
      headers: { Prefer: "return=representation" },
    });
    if (!r.ok) return texto(`Error borrando la nota (${r.status})`, true);
    const filas: Nota[] = await r.json();
    if (!filas.length) return texto(`No existe la nota #${numero}`, true);
    return texto(`Borrada: ${linea(filas[0])}`);
  }

    if (nombre === "iniciar_cronometro") {
    const nom = texto_o(args.nombre);
    if (!nom) return texto("Falta el nombre de la actividad", true);
    const cs = await rest("kalu_cronometros?select=id,nombre,inicio");
    const lista: any[] = cs.ok ? await cs.json() : [];
    const ya = lista.find((c: any) => normaClave(c.nombre) === normaClave(nom));
    if (ya) return texto("Ya está corriendo '" + ya.nombre + "' desde hace " + Math.round((Date.now() - Date.parse(ya.inicio)) / 60000) + " min.");
    const ins = await rest("kalu_cronometros", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ nombre: nom, categoria: texto_o(args.categoria) || null }),
    });
    if (!ins.ok) return texto("Error iniciando el cronómetro (" + ins.status + ")", true);
    return texto("Cronómetro iniciado: " + nom + ". Cuando termine, para el cronómetro.");
  }

  if (nombre === "ver_cronometros") {
    const cs = await rest("kalu_cronometros?select=id,nombre,inicio,vueltas&order=inicio.asc");
    const lista: any[] = cs.ok ? await cs.json() : [];
    if (!lista.length) return texto("No hay ningún cronómetro corriendo.");
    return texto(lista.map((c: any) => {
      const nv = Array.isArray(c.vueltas) ? c.vueltas.length : 0;
      return c.nombre + ": " + Math.round((Date.now() - Date.parse(c.inicio)) / 60000) + " min" + (nv ? " (" + nv + " vuelta" + (nv === 1 ? "" : "s") + ")" : "");
    }).join("\n"));
  }

  if (nombre === "vuelta_cronometro") {
    const cs = await rest("kalu_cronometros?select=id,nombre,inicio,vueltas&order=inicio.asc");
    const lista: any[] = cs.ok ? await cs.json() : [];
    if (!lista.length) return texto("No hay ningún cronómetro corriendo. Inicia uno primero.", true);
    const cron = texto_o(args.cronometro);
    let c: any = null;
    if (cron) {
      c = lista.find((x: any) => normaClave(x.nombre) === normaClave(cron)) ?? lista.find((x: any) => normaClave(x.nombre).includes(normaClave(cron)));
      if (!c) return texto("No hay cronómetro con ese nombre. Corriendo: " + lista.map((x: any) => x.nombre).join(", "), true);
    } else if (lista.length === 1) {
      c = lista[0];
    } else {
      return texto("Hay varios corriendo: " + lista.map((x: any) => x.nombre).join(", ") + ". Indica en cuál marcar la vuelta (parámetro 'cronometro').", true);
    }
    const vueltas: any[] = Array.isArray(c.vueltas) ? c.vueltas : [];
    const ahora = new Date().toISOString();
    const previo = vueltas.length ? vueltas[vueltas.length - 1].t : c.inicio;
    const seg = (Date.parse(ahora) - Date.parse(previo)) / 1000;
    const num = vueltas.length + 1;
    const nom = texto_o(args.nombre) || ("Vuelta " + num);
    vueltas.push({ n: nom, t: ahora });
    const up = await rest("kalu_cronometros?id=eq." + c.id, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ vueltas }),
    });
    if (!up.ok) return texto("Error marcando la vuelta (" + up.status + "). El cronómetro sigue corriendo.", true);
    const total = (Date.parse(ahora) - Date.parse(c.inicio)) / 1000;
    let prev = Date.parse(c.inicio);
    const resumen = vueltas.map((v: any, i: number) => {
      const d = (Date.parse(v.t) - prev) / 1000;
      prev = Date.parse(v.t);
      return (i + 1) + ". " + v.n + ": " + fmtSeg(d);
    }).join("\n");
    return texto("Vuelta " + num + " en '" + c.nombre + "': " + nom + " " + fmtSeg(seg) + ". Acumulado: " + fmtSeg(total) + ".\n" + resumen);
  }

  if (nombre === "parar_cronometro") {
    const cs = await rest("kalu_cronometros?select=id,nombre,categoria,inicio,vueltas&order=inicio.asc");
    const lista: any[] = cs.ok ? await cs.json() : [];
    if (!lista.length) return texto("No hay ningún cronómetro corriendo.", true);
    const nom = texto_o(args.nombre);
    let c: any = null;
    if (nom) {
      c = lista.find((x: any) => normaClave(x.nombre) === normaClave(nom)) ?? lista.find((x: any) => normaClave(x.nombre).includes(normaClave(nom)));
      if (!c) return texto("No hay cronómetro con ese nombre. Corriendo: " + lista.map((x: any) => x.nombre).join(", "), true);
    } else if (lista.length === 1) {
      c = lista[0];
    } else {
      return texto("Hay varios corriendo: " + lista.map((x: any) => x.nombre).join(", ") + ". Pregúntale a Alejandro cuál parar.", true);
    }
    const min = Math.max(1, Math.round((Date.now() - Date.parse(c.inicio)) / 60000));
    // Desglose de vueltas (si las hubo): cada vuelta y el tramo final después de la última.
    let desglose = "";
    const vueltasC: any[] = Array.isArray(c.vueltas) ? c.vueltas : [];
    if (vueltasC.length) {
      let prevT = Date.parse(c.inicio);
      const partes = vueltasC.map((v: any, i: number) => {
        const d = (Date.parse(v.t) - prevT) / 1000;
        prevT = Date.parse(v.t);
        return (i + 1) + ". " + v.n + ": " + fmtSeg(d);
      });
      const resto = (Date.now() - prevT) / 1000;
      if (resto >= 5) partes.push((vueltasC.length + 1) + ". Resto: " + fmtSeg(resto));
      desglose = partes.join("; ");
    }
    const clave = normaClave(c.nombre);
    const rr = await rest("kalu_rastreos?clave=eq." + encodeURIComponent(clave) + "&select=id,nombre,categoria,medida,unidad");
    let rastreo: any = rr.ok ? (await rr.json())[0] : null;
    if (!rastreo) {
      const cr = await rest("kalu_rastreos?select=id,nombre,categoria,medida,unidad", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ clave, nombre: c.nombre, categoria: c.categoria || null, medida: "tiempo", unidad: "min" }),
      });
      if (!cr.ok) return texto("Error creando el rastreo (" + cr.status + ")", true);
      rastreo = (await cr.json())[0];
    } else if (rastreo.medida !== "tiempo") {
      return texto("'" + rastreo.nombre + "' ya existe pero no se mide en tiempo, no puedo anotarle minutos.", true);
    }
    const ins = await rest("kalu_registros", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ rastreo_id: rastreo.id, fecha: hoy(), valor: null, minutos: min, nota: [texto_o(args.nota), desglose].filter(Boolean).join(" | ") || null }),
    });
    if (!ins.ok) return texto("Error anotando el tiempo (" + ins.status + "). El cronómetro sigue corriendo.", true);
    await rest("kalu_cronometros?id=eq." + c.id, { method: "DELETE" });
    const tot: any = (await datosRastreos()).find((x: any) => x.id === rastreo.id);
    return texto("Cronómetro parado: " + rastreo.nombre + " " + min + " min. Hoy: " + fmtRastreo(tot, tot.hoy) + " · semana: " + fmtRastreo(tot, tot.sem) + (desglose ? "\nVueltas: " + desglose : ""));
  }

  if (nombre === "anotar_rastreo") {
    const nom = texto_o(args.nombre);
    if (!nom) return texto("Falta el nombre de lo que quieres traquear", true);
    const clave = normaClave(nom);
    const rr = await rest("kalu_rastreos?clave=eq." + encodeURIComponent(clave) + "&select=id,nombre,categoria,medida,unidad");
    let rastreo: any = rr.ok ? (await rr.json())[0] : null;
    let nuevo = false;
    if (!rastreo) {
      const m = texto_o(args.medida);
      if (!["tiempo", "cantidad", "dia"].includes(m)) {
        return texto("'" + nom + "' es nuevo. ¿Se mide en tiempo (minutos), en cantidad (unidades) o como día cumplido? Pregúntaselo a Alejandro y vuelve a llamar con 'medida'.");
      }
      const unidad = texto_o(args.unidad) || (m === "tiempo" ? "min" : "");
      const cr = await rest("kalu_rastreos?select=id,nombre,categoria,medida,unidad", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ clave, nombre: nom, categoria: texto_o(args.categoria) || null, medida: m, unidad: unidad || null }),
      });
      if (!cr.ok) return texto("Error creando el rastreo (" + cr.status + ")", true);
      rastreo = (await cr.json())[0];
      nuevo = true;
    }
    const fecha = texto_o(args.fecha) || hoy();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return texto("Fecha inválida (usa AAAA-MM-DD)", true);
    let valor: any = null, minutos: any = null;
    if (rastreo.medida === "tiempo") {
      minutos = args.minutos !== undefined ? Number(args.minutos) : args.horas !== undefined ? Number(args.horas) * 60 : Number(args.valor);
      if (!isFinite(minutos) || minutos <= 0) return texto("Falta la duración (minutos u horas)", true);
    } else if (rastreo.medida === "cantidad") {
      valor = Number(args.valor);
      if (!isFinite(valor) || valor <= 0) return texto("Falta la cantidad", true);
    } else {
      valor = 1;
      if (args.minutos !== undefined) minutos = Number(args.minutos);
      else if (args.horas !== undefined) minutos = Number(args.horas) * 60;
    }
    const ins = await rest("kalu_registros", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ rastreo_id: rastreo.id, fecha, valor, minutos, nota: texto_o(args.nota) || null }),
    });
    if (!ins.ok) return texto("Error anotando el registro (" + ins.status + ")", true);
    const tot: any = (await datosRastreos()).find((x: any) => x.id === rastreo.id);
    return texto((nuevo ? "Nuevo rastreo creado. " : "") + "Anotado: " + rastreo.nombre + " (" + fecha + "). Hoy: " + fmtRastreo(tot, tot.hoy) + " · semana: " + fmtRastreo(tot, tot.sem) + " · mes: " + fmtRastreo(tot, tot.mes));
  }

  if (nombre === "ver_rastreos") {
    const q = texto_o(args.nombre) ? normaClave(texto_o(args.nombre)) : "";
    let datos = await datosRastreos();
    if (q) datos = datos.filter((x: any) => normaClave(x.nombre).includes(q));
    if (!datos.length) return texto(q ? "No hay un rastreo que se parezca a '" + q + "'" : "Todavía no hay rastreos");
    return texto(datos.map((x: any) => "• " + x.nombre + (x.categoria ? " [" + x.categoria + "]" : "") + ": hoy " + fmtRastreo(x, x.hoy) + " · 7 días " + fmtRastreo(x, x.sem) + " · 30 días " + fmtRastreo(x, x.mes) + " · total " + fmtRastreo(x, x.todo) + (x.medida !== "dia" ? " (" + x.dias_mes + " días activos en 30)" : "") + (x.ultimo ? " · último " + x.ultimo : "")).join("\n"));
  }

  if (nombre === "borrar_registro") {
    const nom = texto_o(args.nombre);
    if (!nom) return texto("Falta el nombre del rastreo", true);
    const rr = await rest("kalu_rastreos?clave=eq." + encodeURIComponent(normaClave(nom)) + "&select=id,nombre");
    const rs: any[] = rr.ok ? await rr.json() : [];
    if (!rs.length) return texto("No existe el rastreo '" + nom + "'", true);
    const g = await rest("kalu_registros?rastreo_id=eq." + rs[0].id + "&select=id,fecha&order=creado_en.desc&limit=1");
    const f: any[] = g.ok ? await g.json() : [];
    if (!f.length) return texto("No hay registros de " + rs[0].nombre, true);
    const d = await rest("kalu_registros?id=eq." + f[0].id, { method: "DELETE" });
    if (!d.ok) return texto("Error borrando (" + d.status + ")", true);
    return texto("Borrado el último registro de " + rs[0].nombre + " (" + f[0].fecha + ").");
  }

  return texto("Herramienta sin implementar", true);
}

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: any };

declare const Supabase: any;
let EMB: any = null;
async function incrustar(txt: string): Promise<number[]> {
  if (!EMB) EMB = new Supabase.ai.Session("gte-small");
  const v = await EMB.run(txt.slice(0, 1500), { mean_pool: true, normalize: true });
  return Array.from(v as ArrayLike<number>);
}
async function textoCompleto(it: any): Promise<string> {
  if (it.origen !== "drive") return it.texto;
  try {
    const m = String(it.mime ?? "");
    const base = G_DRIVE + "/" + encodeURIComponent(it.ref);
    let url = "";
    if (m === "application/vnd.google-apps.document" || m === "application/vnd.google-apps.presentation") url = base + "/export?mimeType=text/plain";
    if (!url) return it.texto;
    const t = await gTexto(it.cuenta, url);
    return it.texto + "\n" + String(t).replace(/\s+/g, " ").slice(0, 1200);
  } catch (_) {
    return it.texto;
  }
}
async function mapaSemantico(llave: any): Promise<any> {
  const items: { origen: string; ref: string; cuenta: string; titulo: string; texto: string; mod?: string; mime?: string; enlace?: string; detalle?: string; fecha?: string }[] = [];
  const rn: any = await ejecutarHerramienta("ver_notas", { estado: "abiertos", limite: 200 }, llave);
  const tn = String(rn?.content?.[0]?.text ?? "");
  for (const l of tn.split("\n")) {
    const m = l.match(/^#(\d+) \[([^\]]*)\] (.*)$/);
    if (!m) continue;
    const c = m[3].replace(/ \(añadido [^)]*\)$/, "");
    items.push({ origen: "nota", ref: m[1], cuenta: "", titulo: c, texto: m[2].split(" · ")[0] + ": " + c, detalle: m[2].split(" · ")[0] });
  }
  for (const f of await gFilas()) {
    try {
      const p = new URLSearchParams({ q: "trashed=false and mimeType!='application/vnd.google-apps.folder'", pageSize: "40", fields: "files(id,name,mimeType,modifiedTime,webViewLink)", orderBy: "modifiedTime desc", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
      const j: any = await gApi(f.etiqueta, G_DRIVE + "?" + p.toString());
      for (const a of j.files ?? []) items.push({ origen: "drive", ref: a.id, cuenta: f.etiqueta, titulo: a.name, texto: a.name, mod: a.modifiedTime, mime: a.mimeType, enlace: a.webViewLink || "", detalle: String(a.mimeType || "").replace("application/vnd.google-apps.", "").replace("application/", ""), fecha: a.modifiedTime });
    } catch (_) {}
  }
  for (const f of await gFilas()) { try { const d1 = new Date(Date.now() - 14 * 864e5).toISOString(), d2 = new Date(Date.now() + 75 * 864e5).toISOString(); const j: any = await gApi(f.etiqueta, G_CAL + "primary/events?" + new URLSearchParams({ timeMin: d1, timeMax: d2, singleEvents: "true", orderBy: "startTime", maxResults: "40", timeZone: ZONA }).toString()); for (const e of j.items ?? []) items.push({ origen: "evento", ref: e.id, cuenta: f.etiqueta, titulo: e.summary || "(sin título)", texto: (e.summary || "") + " " + (e.location || "") + " " + String(e.description || "").replace(/<[^>]*>/g, " ").slice(0, 300), mod: e.updated, enlace: e.htmlLink || "", detalle: e.location || "", fecha: e.start?.dateTime || e.start?.date || "" }); } catch (_) {} }
  const ex = new Map<string, any>();
  const rr = await rest("kalu_vectores?select=origen,ref,cuenta,huella,embedding,enlace,detalle,usos,favorito&limit=1000");
  if (rr.ok) for (const r of await rr.json()) ex.set(r.origen + "|" + r.ref + "|" + r.cuenta, r);
  const nuevos: any[] = [];
  const meta: any[] = [];
  const ok2: { it: any; v: number[] }[] = [];
  let pend = 0;
  for (const it of items) {
    const h = await sha256hex(it.texto + "|" + (it.mod ?? "") + "|c1");
    const e = ex.get(it.origen + "|" + it.ref + "|" + it.cuenta);
    let v: number[] | null = null;
    if (e && e.huella === h) { v = typeof e.embedding === "string" ? JSON.parse(e.embedding) : e.embedding; if (((e.enlace || "") !== (it.enlace || "") || (e.detalle || "") !== (it.detalle || "")) && meta.length < 200) meta.push({ origen: it.origen, ref: it.ref, cuenta: it.cuenta, enlace: it.enlace || null, detalle: it.detalle || null, fecha: it.fecha || null }); }
    else if (nuevos.length < 4) {
      v = await incrustar(await textoCompleto(it));
      nuevos.push({ origen: it.origen, ref: it.ref, cuenta: it.cuenta, titulo: it.titulo, enlace: it.enlace || null, detalle: it.detalle || null, fecha: it.fecha || null, huella: h, embedding: "[" + v.join(",") + "]", actualizado_en: new Date().toISOString() });
    } else pend++;
    if (v) ok2.push({ it, v });
  }
  if (nuevos.length) await rest("kalu_vectores?on_conflict=origen,ref,cuenta", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(nuevos) });
  await Promise.all(meta.slice(0, 30).map((x) => rest("kalu_vectores?origen=eq." + encodeURIComponent(x.origen) + "&ref=eq." + encodeURIComponent(x.ref) + "&cuenta=eq." + encodeURIComponent(x.cuenta), { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ enlace: x.enlace, detalle: x.detalle, fecha: x.fecha }) })));
  const n = ok2.length;
  if (!n) return { items: [], pendientes: pend, total: 0 };
  const d = ok2[0].v.length;
  const mu = new Array(d).fill(0);
  for (const o of ok2) for (let i = 0; i < d; i++) mu[i] += o.v[i] / n;
  const X = ok2.map((o) => o.v.map((x, i) => x - mu[i]));
  const comps: number[][] = [];
  for (let c = 0; c < 3; c++) {
    let w = Array.from({ length: d }, (_, i) => Math.sin(i * 12.9898 + c * 78.233));
    for (let it = 0; it < 40; it++) {
      const z = X.map((r) => r.reduce((s, x, i) => s + x * w[i], 0));
      const w2 = new Array(d).fill(0);
      for (let k = 0; k < n; k++) for (let i = 0; i < d; i++) w2[i] += X[k][i] * z[k];
      for (const q of comps) { const dp = w2.reduce((s, x, i) => s + x * q[i], 0); for (let i = 0; i < d; i++) w2[i] -= dp * q[i]; }
      const nm = Math.sqrt(w2.reduce((s, x) => s + x * x, 0)) || 1;
      w = w2.map((x) => x / nm);
    }
    comps.push(w);
  }
  const P = X.map((r) => comps.map((q) => r.reduce((s, x, i) => s + x * q[i], 0)));
  const mx = [0, 1, 2].map((a) => Math.max(1e-9, ...P.map((p) => Math.abs(p[a]))));
  const out = ok2.map((o, i) => {
    let cerca = 0, best = -1, bs = -2;
    const cands: any[] = [];
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const s = o.v.reduce((a, x, k) => a + x * ok2[j].v[k], 0);
      if (s >= 0.85) cerca++;
      if (ok2[j].it.origen !== o.it.origen) cands.push({ j, s });
      if (ok2[j].it.origen !== o.it.origen && s > bs) { bs = s; best = j; }
    }
    return { o: o.it.origen, r: o.it.ref, c: o.it.cuenta, t: o.it.titulo, p: [0, 1, 2].map((a) => Math.round((P[i][a] / mx[a]) * 1000) / 1000), k: cerca, u: Number(ex.get(o.it.origen + "|" + o.it.ref + "|" + o.it.cuenta)?.usos) || 0, fv: !!ex.get(o.it.origen + "|" + o.it.ref + "|" + o.it.cuenta)?.favorito, e: o.it.enlace || "", d: o.it.detalle || "", f: o.it.fecha || null, rel: cands.sort((a, b) => b.s - a.s).slice(0, 3).filter((x) => x.s >= 0.8).map((x) => ({ o: ok2[x.j].it.origen, r: ok2[x.j].it.ref, c: ok2[x.j].it.cuenta, t: ok2[x.j].it.titulo, s: Math.round(x.s * 100) / 100 })), cerca: best >= 0 ? { t: ok2[best].it.titulo, s: Math.round(bs * 100) / 100 } : null };
  });
  return { items: out, pendientes: pend, total: n };
}

async function manejarMensaje(msg: Rpc, llave: Llave) {
  const esNotificacion = msg.id === undefined || msg.id === null;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id, result });
  const fallo = (code: number, message: string) => ({
    jsonrpc: "2.0",
    id: msg.id ?? null,
    error: { code, message },
  });

  switch (msg.method) {
    case "initialize":
      return ok({
        protocolVersion: msg.params?.protocolVersion ?? "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "kalu", version: VERSION },
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({
        tools: HERRAMIENTAS.map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema,
        })),
      });
    case "tools/call": {
      const nombre = msg.params?.name;
      await registrarUso(llave, `tools/call:${nombre}`);
      const resultado = await ejecutarHerramienta(nombre, msg.params?.arguments ?? {}, llave);
      return ok(resultado);
    }
    case "kalu/pulso": {
      const r = await rest(`brain_uso_llaves?llave_id=neq.${llave.id}&select=accion,usada_en&order=usada_en.desc&limit=8`);
      const filas = r.ok ? await r.json() : [];
      return ok({ ahora: new Date().toISOString(), pulsos: filas });
    }
    case "kalu/push": {
      try {
        const p: any = (msg as any).params ?? {};
        if (p.accion === "guardar" && p.sub && typeof p.sub.endpoint === "string") {
          await rest("kalu_push?on_conflict=endpoint", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{ endpoint: p.sub.endpoint, sub: p.sub }]) });
        } else if (p.accion === "borrar" && typeof p.endpoint === "string") {
          await rest("kalu_push?endpoint=eq." + encodeURIComponent(p.endpoint), { method: "DELETE" });
        }
        const r = await rest("kalu_push?select=sub");
        return ok({ subs: (await r.json()).map((x: any) => x.sub) });
      } catch (e) { return fallo(-32000, "push: " + String((e as any)?.message ?? e)); }
    }
    case "kalu/marcas": {
      try {
        const p: any = (msg as any).params ?? {};
        if (p.numero !== undefined) {
          const n = Number(p.numero);
          if (!Number.isInteger(n) || n < 0) return fallo(-32602, "numero invalido");
          if (p.on) await rest("kalu_marcas?on_conflict=numero", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify([{ numero: n }]) });
          else await rest("kalu_marcas?numero=eq." + n, { method: "DELETE" });
        }
        const r = await rest("kalu_marcas?select=numero,marcado_en");
        return ok({ marcas: await r.json() });
      } catch (e) {
        return fallo(-32000, "marcas: " + String((e as any)?.message ?? e));
      }
    }
    case "kalu/uso": {
      try {
        const p: any = (msg as any).params ?? {};
        const o = String(p.o ?? ""), r = String(p.r ?? "").slice(0, 200), c = String(p.c ?? "").slice(0, 40);
        if (!["nota", "drive", "evento"].includes(o) || !r) return fallo(-32602, "item invalido");
        const filtro = "kalu_vectores?origen=eq." + encodeURIComponent(o) + "&ref=eq." + encodeURIComponent(r) + "&cuenta=eq." + encodeURIComponent(c);
        if (p.fav !== undefined) await rest(filtro, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ favorito: !!p.fav }) });
        if (p.uso) {
          const rr = await rest(filtro + "&select=usos");
          const fila = rr.ok ? (await rr.json())[0] : null;
          if (fila) await rest(filtro, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ usos: (Number(fila.usos) || 0) + 1 }) });
        }
        return ok({ ok: true });
      } catch (e) {
        return fallo(-32000, "uso: " + String((e as any)?.message ?? e));
      }
    }
    case "kalu/rastreos": {
      try {
        return ok({ rastreos: await datosRastreos() });
      } catch (e) {
        return fallo(-32000, "rastreos: " + String((e as any)?.message ?? e));
      }
    }
    case "kalu/mapa": {
      try {
        return ok(await mapaSemantico(llave));
      } catch (e) {
        return fallo(-32000, "mapa: " + String((e as any)?.message ?? e));
      }
    }
    default:
      if (esNotificacion) return null;
      return fallo(-32601, `Método no soportado: ${msg.method}`);
  }
}

Deno.serve(async (req: Request) => {
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...CORS },
    });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET") {
    if (new URL(req.url).pathname.endsWith("/google/callback")) return await googleCallback(req);
    return new Response("Usa POST", { status: 405, headers: CORS });
  }
  if (req.method !== "POST") return new Response(null, { status: 405, headers: CORS });

  const llave = await autenticar(req);
  if (!llave) return json({ error: "Llave inválida o revocada" }, 401);

  let cuerpo: Rpc | Rpc[];
  try {
    cuerpo = await req.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } }, 400);
  }

  if (Array.isArray(cuerpo)) {
    const respuestas = (await Promise.all(cuerpo.map((m) => manejarMensaje(m, llave)))).filter(
      (r) => r !== null,
    );
    return respuestas.length ? json(respuestas) : new Response(null, { status: 202, headers: CORS });
  }

  const respuesta = await manejarMensaje(cuerpo, llave);
  return respuesta === null ? new Response(null, { status: 202, headers: CORS }) : json(respuesta);
});
