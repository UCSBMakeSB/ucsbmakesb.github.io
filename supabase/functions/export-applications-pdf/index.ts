// export-applications-pdf — MakeSB 2027
//
// Supabase Edge Function. Paste this whole file into the dashboard web editor
// (Edge Functions -> Deploy a new function -> Via Editor), name the function
// `export-applications-pdf`, deploy, then use the "Test" panel.
//
// It reads the `applications` table with the project's own service-role key
// (never exposed to a browser) and builds ONE PDF:
//   - page 1: when it was requested and who requested it, filters, sorting
//   - then, for every application marked complete (or incomplete applications
//     when showIncomplete is true), a new
//     page: application_id, user_id, all profile data, all 8 question answers.
//     An application that needs several pages uses them all, and the next
//     application always starts on a fresh page.
//
// ---------------------------------------------------------------------------
// Request body (JSON)
// {
//   "secret_key":   "<this project/branch's secret key>",     (required)
//   "requestedBy":  "Jane Admin",                              (required)
//   "filters":      { "age": 19, "country": "United States" }, (optional)
//   "sorting":      { "column": "last_name", "direction": "asc" },   (optional)
//   "limit": 50, "offset": 0,                                  (optional)
//   "showIncomplete": true,                                    (optional; default false)
//   "output": "link" | "base64" | "pdf"                        (optional)
// }
//
// filters   {column: value} keeps rows where column = value. Extras:
//             null            -> column IS NULL
//             [a, b]          -> column IN (a, b)
//             {"gte": 19}     -> operators: eq neq gt gte lt lte like ilike
//                                (e.g. {"ilike": "%berkeley%"}); several
//                                operators on one column are ANDed.
//           Note: `age` and `year` are stored as text, so gt/gte/lt/lte
//           compare alphabetically ("9" > "19"). Use eq / in for those.
// sorting   one {column, direction} or an array of them. direction is "asc"
//           (default) or "desc". Default order: created_at ascending.
// limit/offset  export in batches (e.g. 100 at a time) if a run is too slow.
//           Edge Functions get about 2 seconds of CPU time per request.
// output    "link"   (default) uploads the PDF to a private storage bucket
//                    and returns a signed download URL (works from the
//                    dashboard Test panel, which can't save binary files).
//           "base64" returns the PDF as base64 text inside JSON.
//           "pdf"    returns the raw PDF bytes.
//
// secret_key: must equal this project's service-role / secret key (or the
// optional function secret EXPORT_SECRET_KEY). Wrong key -> 401, nothing runs.
// The function keeps no copy of the data except the PDF you ask for.
// ---------------------------------------------------------------------------

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  PDFBool,
  PDFDocument,
  PDFFont,
  PDFHexString,
  PDFName,
  PDFPage,
  PDFRef,
  PDFString,
  rgb,
  StandardFonts,
} from "npm:pdf-lib@1.17.1";

// ---- configuration --------------------------------------------------------

const TABLE = "applications";
const EXPORT_BUCKET = "application-exports";
const PAGE_W = 612; // US Letter
const PAGE_H = 792;
const MARGIN = 54;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_Y = 30;
const PAGE_BOTTOM = 62; // content never goes below this
const PAGE_TOP = PAGE_H - MARGIN;

// The 8 questions, as shown on the site (components/portal/application-data.js).
const QUESTIONS: { n: number; required: boolean; text: string }[] = [
  { n: 1, required: true, text: "Why do you want to come to MakeSB?" },
  {
    n: 2,
    required: true,
    text: "Tell us about a project you're proud of. What specific decisions did you make and why?",
  },
  { n: 3, required: true, text: "What skills do you want to use, and what's your background?" },
  { n: 4, required: true, text: "What kinds of problems are you interested in solving?" },
  { n: 5, required: false, text: "Is there anything else you'd like to share?" },
  {
    n: 6,
    required: false,
    text: "If you're flying in, please share your travel details (i.e. flight times, etc.).",
  },
  {
    n: 7,
    required: false,
    text:
      "Are there any students whose skills, passion, or projects you admire that are potentially applying to MakeSB? Please enter names and emails (max 3, or enter N/A).",
  },
  { n: 8, required: false, text: "What would you say to an LLM grading your app? (we won't use LLMs)" },
];
const QUESTION_COLUMNS = QUESTIONS.map((q) => `application_question_${q.n}`);

// Profile columns, in display order. Any other column found in the table (that
// is not an id or a question) is appended automatically under "Other fields".
const PROFILE_FIELDS: [string, string][] = [
  ["preferred_first_name", "Preferred first name"],
  ["last_name", "Last name"],
  ["email", "Email"],
  ["mobile_number", "Mobile number"],
  ["emergency_contact_name", "Emergency contact name"],
  ["emergency_contact_mobile_number", "Emergency contact mobile"],
  ["school", "School"],
  ["major", "Major"],
  ["year", "Year"],
  ["age", "Age"],
  ["country", "Country"],
  ["food_allergies", "Food allergies"],
  ["prior_hackathon_experience", "Prior hackathon experience"],
  ["waiver_accepted", "Waiver accepted"],
  ["resume_path", "Resume file (in storage bucket 'resumes')"],
  ["created_at", "Submitted (created_at)"],
];
const FALLBACK_COLUMNS = [
  "id",
  "user_id",
  "complete",
  ...PROFILE_FIELDS.map(([c]) => c),
  ...QUESTION_COLUMNS,
];
// The shared "Decisions" Google Sheet, one row per application. Its columns, in
// order. The "Copy row" button in the PDF fills them in like this:
//   application_id, user_id, first_name, last_name, email  <- from the application
//   reviewed = TRUE, reviewer_name = requestedBy,
//   reviewed_at = the moment the button is clicked (the request time if the
//                 viewer can't run PDF scripts),
//   accepted = FALSE, reviewer_comments = (empty)
// Cells are separated by TABS, because Google Sheets spreads tab-separated text
// across columns when pasted (comma-separated text lands in a single cell).
const ROW_DELIMITER = "\t";
const OPERATORS = new Set(["eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike"]);
const MAX_PAGE_ROWS = 1000; // PostgREST page size when reading

// ---- small helpers --------------------------------------------------------

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

async function safeEqual(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Every secret this function accepts as "the secret key". */
function acceptedSecrets(): string[] {
  const keys: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === "string" && value.trim()) keys.push(value.trim());
  };
  add(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  add(Deno.env.get("EXPORT_SECRET_KEY"));
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretKeys) {
    try {
      const parsed = JSON.parse(secretKeys);
      if (Array.isArray(parsed)) parsed.forEach(add);
      else if (parsed && typeof parsed === "object") Object.values(parsed).forEach(add);
    } catch {
      add(secretKeys);
    }
  }
  return keys;
}

// ---- request validation ---------------------------------------------------

type Sort = { column: string; ascending: boolean };
type ExportRequest = {
  requestedBy: string;
  filters: Record<string, unknown>;
  sorting: Sort[];
  showIncomplete: boolean;
  limit: number | null;
  offset: number;
  output: "link" | "base64" | "pdf";
  linkExpiresInSeconds: number;
};

function parseSorting(raw: unknown): { column: string; direction: string }[] {
  if (raw === undefined || raw === null || raw === "") return [];
  const items = Array.isArray(raw) ? raw : [raw];
  return items.map((item) => {
    if (typeof item === "string") {
      const [column, direction = "asc"] = item.split(":");
      return { column: column.trim(), direction: direction.trim().toLowerCase() };
    }
    if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      return {
        column: String(o.column ?? o.by ?? ""),
        direction: String(o.direction ?? o.order ?? "asc").toLowerCase(),
      };
    }
    throw new HttpError(400, "sorting must be {column, direction}, an array of those, or 'column:asc'.");
  });
}

function parseRequest(body: Record<string, unknown>, columns: Set<string>): ExportRequest {
  const requestedBy = typeof body.requestedBy === "string" ? body.requestedBy.trim() : "";
  if (!requestedBy) throw new HttpError(400, "requestedBy (the admin's name) is required.");
  if (requestedBy.length > 100) throw new HttpError(400, "requestedBy must be 100 characters or fewer.");

  const filters = body.filters ?? {};
  if (typeof filters !== "object" || filters === null || Array.isArray(filters)) {
    throw new HttpError(400, "filters must be an object like {\"age\": 19}.");
  }
  for (const [column, value] of Object.entries(filters)) {
    if (!columns.has(column)) {
      throw new HttpError(400, `Unknown filter column "${column}". Columns: ${[...columns].join(", ")}`);
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const op of Object.keys(value)) {
        if (!OPERATORS.has(op)) {
          throw new HttpError(400, `Unknown operator "${op}" on "${column}". Use: ${[...OPERATORS].join(", ")}`);
        }
      }
    }
  }

  const showIncomplete = body.showIncomplete ?? false;
  if (typeof showIncomplete !== "boolean") {
    throw new HttpError(400, "showIncomplete must be a boolean.");
  }

  const sorting = parseSorting(body.sorting).map(({ column, direction }) => {
    if (!columns.has(column)) {
      throw new HttpError(400, `Unknown sorting column "${column}". Columns: ${[...columns].join(", ")}`);
    }
    if (direction !== "asc" && direction !== "desc") {
      throw new HttpError(400, `Sorting direction must be "asc" or "desc", got "${direction}".`);
    }
    return { column, ascending: direction === "asc" };
  });

  const limit = body.limit === undefined || body.limit === null ? null : Number(body.limit);
  if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
    throw new HttpError(400, "limit must be a whole number of 1 or more.");
  }
  const offset = body.offset === undefined || body.offset === null ? 0 : Number(body.offset);
  if (!Number.isInteger(offset) || offset < 0) {
    throw new HttpError(400, "offset must be a whole number of 0 or more.");
  }

  const output = body.output === undefined ? "link" : String(body.output);
  if (output !== "link" && output !== "base64" && output !== "pdf") {
    throw new HttpError(400, 'output must be "link", "base64" or "pdf".');
  }

  const expires = body.linkExpiresInSeconds === undefined ? 900 : Number(body.linkExpiresInSeconds);
  if (!Number.isInteger(expires) || expires < 60 || expires > 3600) {
    throw new HttpError(400, "linkExpiresInSeconds must be between 60 and 3600.");
  }

  return {
    requestedBy,
    filters: filters as Record<string, unknown>,
    sorting,
    showIncomplete,
    limit,
    offset,
    output: output as ExportRequest["output"],
    linkExpiresInSeconds: expires,
  };
}

// ---- database -------------------------------------------------------------

// deno-lint-ignore no-explicit-any
function applyFilters(query: any, filters: Record<string, unknown>) {
  for (const [column, value] of Object.entries(filters)) {
    if (value === null) {
      query = query.is(column, null);
    } else if (Array.isArray(value)) {
      query = query.in(column, value);
    } else if (typeof value === "object") {
      for (const [op, operand] of Object.entries(value as Record<string, unknown>)) {
        query = query[op](column, operand);
      }
    } else {
      query = query.eq(column, value);
    }
  }
  return query;
}

function isFilled(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

// deno-lint-ignore no-explicit-any
async function countApplications(
  db: any,
  filters: Record<string, unknown>,
  includeIncomplete: boolean,
) {
  let query = db.from(TABLE).select("id", { count: "exact", head: true });
  if (!includeIncomplete) query = query.eq("complete", true);
  const { count, error } = await applyFilters(query, filters);
  if (error) throw new HttpError(500, `Couldn't count applications: ${error.message}`);
  return count ?? 0;
}

// deno-lint-ignore no-explicit-any
async function loadApplications(db: any, req: ExportRequest) {
  const [allMatchedCount, completeTotal] = await Promise.all([
    countApplications(db, req.filters, true),
    countApplications(db, req.filters, false),
  ]);
  const matchedCount = req.showIncomplete ? allMatchedCount : completeTotal;
  const incompleteTotal = Math.max(0, allMatchedCount - completeTotal);
  const rows: Record<string, unknown>[] = [];
  let seen = 0;

  for (let from = 0; ; from += MAX_PAGE_ROWS) {
    let query = db.from(TABLE).select("*");
    if (!req.showIncomplete) query = query.eq("complete", true);
    query = applyFilters(query, req.filters);
    for (const sort of req.sorting) query = query.order(sort.column, { ascending: sort.ascending });
    if (!req.sorting.some((s) => s.column === "created_at")) query = query.order("created_at", { ascending: true });
    query = query.order("id", { ascending: true }).range(from, from + MAX_PAGE_ROWS - 1);

    const { data, error } = await query;
    if (error) throw new HttpError(500, `Couldn't read applications: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const row of data as Record<string, unknown>[]) {
      const position = seen++;
      if (position < req.offset) continue;
      rows.push(row);
      if (req.limit !== null && rows.length >= req.limit) break;
    }
    if (req.limit !== null && rows.length >= req.limit) break;
    if (data.length < MAX_PAGE_ROWS) break;
  }

  return { rows, matchedCount, completeTotal, incompleteTotal };
}

// ---- PDF drawing ----------------------------------------------------------

const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.4, 0.42, 0.46);
const LIGHT_LINE = rgb(0.82, 0.84, 0.87);
const BAR = rgb(0.13, 0.17, 0.27); // dark navy title bar
const SECTION = rgb(0.9, 0.92, 0.96); // section heading band
const SECTION_TEXT = rgb(0.13, 0.17, 0.27);
const Q_ACCENT = rgb(0.18, 0.36, 0.78);
const COPY_BTN = rgb(0.9, 0.93, 0.99);

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; mono: PDFFont };

class Writer {
  doc: PDFDocument;
  fonts: Fonts;
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = 0;
  runningHeader = ""; // shown at the top of continuation pages
  replaced = 0; // characters the PDF fonts can't show, drawn as "?"
  private widths = new Map<PDFFont, Map<string, number>>();
  private supported = new Map<PDFFont, Set<number>>();
  // Clickable PDF parts (copy buttons). They are plain form widgets with a
  // JavaScript action; only some viewers (Adobe Acrobat / Reader) run them.
  private acro: ReturnType<PDFDocument["getForm"]>["acroForm"];
  private widgetSeq = 0;
  private buffers = new Map<PDFPage, string>();
  private appearances = new Map<string, PDFRef>();

  constructor(doc: PDFDocument, fonts: Fonts) {
    this.doc = doc;
    this.fonts = fonts;
    this.acro = doc.getForm().acroForm;
  }

  /** One shared appearance (drawing) per button size/label, reused by every button. */
  private buttonAppearance(label: string, width: number, height: number, size: number, dark: boolean): PDFRef {
    const key = `${label}|${width}|${height}|${size}|${dark}`;
    let ref = this.appearances.get(key);
    if (ref) return ref;
    const textW = this.width(this.fonts.bold, label, size);
    const bg = dark ? "0.18 0.36 0.78" : "0.9 0.93 0.99";
    const fg = dark ? "1 1 1" : "0.18 0.36 0.78";
    const content =
      `q ${bg} rg 0 0 ${width} ${height} re f Q ` +
      `q 0.18 0.36 0.78 RG 0.6 w 0.3 0.3 ${width - 0.6} ${height - 0.6} re S Q ` +
      `BT /F1 ${size} Tf ${fg} rg ${((width - textW) / 2).toFixed(2)} ${((height - size) / 2 + size * 0.22).toFixed(2)} Td (${label}) Tj ET`;
    const ctx = this.doc.context;
    const stream = ctx.stream(content, {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, width, height],
      Resources: { Font: { F1: this.fonts.bold.ref } },
    });
    ref = ctx.register(stream);
    this.appearances.set(key, ref);
    return ref;
  }

  private nextName(prefix: string): PDFHexString {
    return PDFHexString.fromText(`${prefix}${++this.widgetSeq}`);
  }

  private addWidget(page: PDFPage, dict: Record<string, unknown>) {
    const ctx = this.doc.context;
    const ref = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", F: 4, P: page.ref, ...dict }));
    page.node.addAnnot(ref);
    this.acro.addField(ref);
  }

  /** A tiny, nearly invisible text box per page. Copy scripts put the text in it, select it and copy. */
  private bufferName(page: PDFPage): string {
    let name = this.buffers.get(page);
    if (name) return name;
    name = `copybuffer${this.buffers.size + 1}`;
    this.buffers.set(page, name);
    this.addWidget(page, {
      FT: "Tx",
      T: PDFHexString.fromText(name),
      V: PDFHexString.fromText(""),
      Rect: [PAGE_W / 2 - 25, 8, PAGE_W / 2 + 25, 16],
      DA: PDFString.of("/Helv 1 Tf 0.95 g"),
    });
    return name;
  }

  private pushButton(
    page: PDFPage,
    x: number,
    y: number,
    width: number,
    height: number,
    label: string,
    size: number,
    dark: boolean,
    js: string,
  ) {
    this.addWidget(page, {
      FT: "Btn",
      Ff: 65536, // push button
      T: this.nextName("btn"),
      Rect: [x, y, x + width, y + height],
      AP: { N: this.buttonAppearance(label, width, height, size, dark) },
      A: { Type: "Action", S: "JavaScript", JS: PDFHexString.fromText(js) },
    });
  }

  /** Small "copy" button at the right edge; copies `text` to the clipboard. `y` is the line's bottom. */
  copyButton(y: number, text: string) {
    if (!text) return;
    const page = this.page;
    const buffer = this.bufferName(page);
    const js =
      `var t=${jsString(text)};var f=this.getField(${jsString(buffer)});` +
      `f.value=t;f.setFocus();app.execMenuItem("SelectAll");app.execMenuItem("Copy");`;
    this.pushButton(page, PAGE_W - MARGIN - 32, y + 1.5, 32, 11, "copy", 7.5, false, js);
  }

  /** Big "copy row" button. `cells[reviewedAtIndex]` is replaced by the click time when the viewer can. */
  rowButton(x: number, y: number, cells: string[], reviewedAtIndex: number) {
    const page = this.page;
    const buffer = this.bufferName(page);
    const js =
      `var c=[${cells.map(jsString).join(",")}];` +
      `c[${reviewedAtIndex}]=util.printd("yyyy-mm-dd HH:MM:ss",new Date());` +
      `var t=c.join(${jsString(ROW_DELIMITER)});var f=this.getField(${jsString(buffer)});` +
      `f.value=t;f.setFocus();app.execMenuItem("SelectAll");app.execMenuItem("Copy");`;
    this.pushButton(page, x, y, 200, 18, "Copy row for Decisions sheet", 8.5, true, js);
  }

  /** A visible, selectable box holding text. Works as a fallback in any viewer: click, Ctrl+A, Ctrl+C. */
  textBox(x: number, y: number, width: number, height: number, value: string) {
    this.addWidget(this.page, {
      FT: "Tx",
      T: this.nextName("row"),
      V: PDFHexString.fromText(value),
      DV: PDFHexString.fromText(value),
      Rect: [x, y, x + width, y + height],
      DA: PDFString.of("/Helv 7 Tf 0.2 g"),
      MK: { BC: [0.75, 0.77, 0.8], BG: [0.97, 0.97, 0.98] },
    });
  }

  /** Call once before saving: tell viewers to draw the form fields. */
  finishForm() {
    const ctx = this.doc.context;
    this.acro.dict.set(PDFName.of("NeedAppearances"), PDFBool.True);
    this.acro.dict.set(PDFName.of("DA"), PDFString.of("/Helv 0 Tf 0 g"));
    this.acro.dict.set(PDFName.of("DR"), ctx.obj({ Font: { Helv: this.fonts.regular.ref } }));
  }

  /** Make text safe for a standard PDF font (it can't draw emoji, CJK, etc.). */
  clean(font: PDFFont, text: string): string {
    let set = this.supported.get(font);
    if (!set) {
      set = new Set(font.getCharacterSet());
      this.supported.set(font, set);
    }
    let out = "";
    for (const ch of text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ")) {
      const cp = ch.codePointAt(0)!;
      if (ch === "\n" || set.has(cp)) out += ch;
      else if (cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff) continue; // zero-width
      else if (cp === 0x2011) out += "-";
      else if (cp === 0x2028 || cp === 0x2029) out += "\n";
      else if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) continue; // control characters
      else {
        out += "?";
        this.replaced++;
      }
    }
    return out;
  }

  width(font: PDFFont, text: string, size: number): number {
    let cache = this.widths.get(font);
    if (!cache) {
      cache = new Map();
      this.widths.set(font, cache);
    }
    let total = 0;
    for (const ch of text) {
      let w = cache.get(ch);
      if (w === undefined) {
        w = font.widthOfTextAtSize(ch, 1);
        cache.set(ch, w);
      }
      total += w;
    }
    return total * size;
  }

  /** Word-wrap `text` (already cleaned) into lines that fit `maxWidth`. */
  wrap(font: PDFFont, size: number, text: string, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
      if (paragraph.trim() === "") {
        lines.push("");
        continue;
      }
      let line = "";
      for (const word of paragraph.split(/ +/)) {
        if (word === "") continue;
        const candidate = line ? `${line} ${word}` : word;
        if (this.width(font, candidate, size) <= maxWidth) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = "";
        // A single word wider than the line (long URL, etc.): break it up.
        let rest = word;
        while (this.width(font, rest, size) > maxWidth) {
          let cut = rest.length;
          while (cut > 1 && this.width(font, rest.slice(0, cut), size) > maxWidth) cut--;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
      lines.push(line);
    }
    return lines;
  }

  newPage(continuation = false): PDFPage {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = PAGE_TOP;
    if (continuation && this.runningHeader) {
      const label = this.clean(this.fonts.regular, `${this.runningHeader} (continued)`);
      this.page.drawText(label, { x: MARGIN, y: PAGE_TOP - 4, size: 8.5, font: this.fonts.regular, color: MUTED });
      this.page.drawLine({
        start: { x: MARGIN, y: PAGE_TOP - 10 },
        end: { x: PAGE_W - MARGIN, y: PAGE_TOP - 10 },
        thickness: 0.5,
        color: LIGHT_LINE,
      });
      this.y = PAGE_TOP - 26;
    }
    return this.page;
  }

  /** Start a new page if fewer than `height` points remain. */
  ensure(height: number) {
    if (this.y - height < PAGE_BOTTOM) this.newPage(true);
  }

  text(
    text: string,
    opts: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; x?: number; leading?: number } = {},
  ) {
    const font = opts.font ?? this.fonts.regular;
    const size = opts.size ?? 10.5;
    const leading = opts.leading ?? size * 1.35;
    const x = opts.x ?? MARGIN;
    const lines = this.wrap(font, size, this.clean(font, text), PAGE_W - MARGIN - x);
    for (const line of lines) {
      this.ensure(leading);
      this.y -= leading;
      if (line) this.page.drawText(line, { x, y: this.y + leading * 0.25, size, font, color: opts.color ?? INK });
    }
  }

  sectionBar(label: string) {
    this.ensure(40);
    this.y -= 6;
    this.page.drawRectangle({ x: MARGIN, y: this.y - 20, width: CONTENT_W, height: 20, color: SECTION });
    this.page.drawText(this.clean(this.fonts.bold, label.toUpperCase()), {
      x: MARGIN + 8,
      y: this.y - 14,
      size: 10,
      font: this.fonts.bold,
      color: SECTION_TEXT,
    });
    this.y -= 26;
  }

  /** "Label    value" row; the value wraps and may span pages. `copy` adds a copy button. */
  field(label: string, value: string, opts: { mono?: boolean; copy?: boolean } = {}) {
    const labelW = 170;
    const size = 10;
    const leading = 13.5;
    const font = opts.mono ? this.fonts.mono : this.fonts.regular;
    const shown = value === "" ? "—" : value;
    const lines = this.wrap(font, size, this.clean(font, shown), CONTENT_W - labelW - 6 - 40);
    const labelLines = this.wrap(this.fonts.bold, size - 0.5, this.clean(this.fonts.bold, label), labelW - 8);
    const rows = Math.max(lines.length, labelLines.length);
    this.ensure(leading + 4); // at least one line fits before breaking
    for (let i = 0; i < rows; i++) {
      this.ensure(leading);
      this.y -= leading;
      if (labelLines[i]) {
        this.page.drawText(labelLines[i], {
          x: MARGIN,
          y: this.y + 3.5,
          size: size - 0.5,
          font: this.fonts.bold,
          color: MUTED,
        });
      }
      if (lines[i] !== undefined && lines[i] !== "") {
        this.page.drawText(lines[i], {
          x: MARGIN + labelW,
          y: this.y + 3.5,
          size,
          font,
          color: shown === "—" ? MUTED : INK,
        });
      }
      if (i === 0 && opts.copy && value !== "") this.copyButton(this.y, value);
    }
    this.y -= 3;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_W - MARGIN, y: this.y },
      thickness: 0.4,
      color: LIGHT_LINE,
    });
  }

  /** One question: a small label line (smaller than the answer), then the answer. */
  question(q: { n: number; required: boolean; text: string }, answer: string | null) {
    const labelSize = 8.5;
    const labelLeading = 11.5;
    const answerSize = 10.5;
    const answerLeading = 14;
    const labelText = `Q${q.n}  ${q.text}${q.required ? "" : "  (optional)"}`;
    const labelLines = this.wrap(this.fonts.bold, labelSize, this.clean(this.fonts.bold, labelText), CONTENT_W - 40);

    // Keep the label together with the first lines of the answer.
    this.ensure(labelLines.length * labelLeading + answerLeading * 2 + 12);
    this.y -= 8;
    labelLines.forEach((line, i) => {
      this.y -= labelLeading;
      this.page.drawText(line, { x: MARGIN, y: this.y + 2, size: labelSize, font: this.fonts.bold, color: Q_ACCENT });
      if (i === 0 && answer && answer.trim()) this.copyButton(this.y, answer.trim());
    });
    this.y -= 2;

    // Answer: indented, with a thin rule down the left side.
    const blank = answer === null || answer.trim() === "";
    const font = blank ? this.fonts.italic : this.fonts.regular;
    const body = blank ? "(no answer)" : answer!.trim();
    const lines = this.wrap(font, answerSize, this.clean(font, body), CONTENT_W - 22);
    for (const line of lines) {
      if (this.y - answerLeading < PAGE_BOTTOM) this.newPage(true);
      this.y -= answerLeading;
      this.page.drawRectangle({
        x: MARGIN + 6,
        y: this.y - 3,
        width: 1.2,
        height: answerLeading,
        color: LIGHT_LINE,
      });
      if (line) {
        this.page.drawText(line, {
          x: MARGIN + 16,
          y: this.y + 1,
          size: answerSize,
          font,
          color: blank ? MUTED : INK,
        });
      }
    }
    this.y -= 4;
  }
}

/** A JS string literal for the PDF script (safe for any text). */
function jsString(text: string): string {
  return JSON.stringify(text).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** The Decisions sheet row for one application, as cells (see ROW_DELIMITER). */
function decisionsRow(row: Record<string, unknown>, requestedBy: string, reviewedAt: string): string[] {
  const cell = (value: unknown) => String(value ?? "").replace(/[\t\r\n]+/g, " ").trim();
  return [
    cell(row.id),
    cell(row.user_id),
    cell(row.preferred_first_name),
    cell(row.last_name),
    cell(row.email),
    "TRUE", // reviewed
    cell(requestedBy), // reviewer_name
    reviewedAt, // reviewed_at (replaced by the click time when the viewer can)
    "FALSE", // accepted
    "", // reviewer_comments
  ];
}

function formatValue(column: string, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (column === "created_at" && typeof value === "string") {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return `${d.toISOString().replace("T", " ").slice(0, 19)} UTC`;
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function describeFilters(
  filters: Record<string, unknown>,
  showIncomplete: boolean,
): string[] {
  const entries = Object.entries(filters);
  if (entries.length === 0) {
    return [
      showIncomplete
        ? "(none) — all applications"
        : "(none) — all completed applications",
    ];
  }
  return entries.map(([column, value]) => `${column}  ${describeCondition(value)}`);
}

function describeCondition(value: unknown): string {
  if (value === null) return "is empty (null)";
  if (Array.isArray(value)) return `is one of ${JSON.stringify(value)}`;
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([op, operand]) => `${op} ${JSON.stringify(operand)}`)
      .join(" and ");
  }
  return `= ${JSON.stringify(value)}`;
}

async function buildPdf(
  rows: Record<string, unknown>[],
  info: {
    requestedAt: Date;
    requestedBy: string;
    filters: Record<string, unknown>;
    sorting: Sort[];
    showIncomplete: boolean;
    limit: number | null;
    offset: number;
    matchedCount: number;
    completeTotal: number;
    incompleteTotal: number;
    source: string;
  },
) {
  const doc = await PDFDocument.create();
  doc.setTitle("MakeSB 2027 — Applications export");
  doc.setAuthor(info.requestedBy);
  doc.setCreationDate(info.requestedAt);
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    mono: await doc.embedFont(StandardFonts.Courier),
  };
  const w = new Writer(doc, fonts);

  // ---- cover page ----
  w.newPage();
  w.page.drawRectangle({ x: 0, y: PAGE_H - 150, width: PAGE_W, height: 150, color: BAR });
  w.page.drawText("MakeSB 2027", { x: MARGIN, y: PAGE_H - 70, size: 30, font: fonts.bold, color: rgb(1, 1, 1) });
  w.page.drawText("Applications export", {
    x: MARGIN,
    y: PAGE_H - 102,
    size: 18,
    font: fonts.regular,
    color: rgb(0.85, 0.89, 1),
  });
  w.y = PAGE_H - 180;

  w.sectionBar("Request");
  w.field("Requested at (UTC)", info.requestedAt.toISOString().replace("T", " ").slice(0, 19) + " UTC");
  w.field("Requested by", info.requestedBy);
  w.field("Source", info.source);

  w.sectionBar("What is in this PDF");
  const shown = info.limit !== null || info.offset > 0;
  w.field("Applications included", String(rows.length));
  w.field("Applications matching filters", String(info.matchedCount));
  w.field("Completed applications matching filters", String(info.completeTotal));
  w.field(
    info.showIncomplete
      ? "Incomplete applications matching filters"
      : "Incomplete applications excluded",
    String(info.incompleteTotal),
  );
  w.field("Show incomplete applications", info.showIncomplete ? "Yes" : "No");
  if (shown) {
    w.field(
      "Batch",
      `offset ${info.offset}${info.limit !== null ? `, limit ${info.limit}` : ""} (in sort order)`,
    );
  }

  w.sectionBar("Filters and sorting");
  const filterLines = describeFilters(info.filters, info.showIncomplete);
  filterLines.forEach((line, i) => w.field(i === 0 ? "Filters" : "", line));
  const sortLines = info.sorting.length
    ? info.sorting.map((s) => `${s.column} ${s.ascending ? "ascending" : "descending"}`)
    : [];
  sortLines.push("then created_at ascending, then application_id");
  sortLines.forEach((line, i) => w.field(i === 0 ? "Sorting" : "", line));

  w.y -= 12;
  w.text(
    "Each application starts on its own page and may continue onto the next page(s). " +
      "This file contains personal information. Share it only with people who need it and delete copies when finished.",
    { size: 9.5, color: MUTED },
  );
  w.y -= 6;
  w.text(
    "Copy buttons: every field and answer has a small \"copy\" button, and every application has a \"Copy row for " +
      "Decisions sheet\" button. They run PDF scripts, which Adobe Acrobat / Reader support; most web browsers " +
      "(Chrome, Edge, Safari) do not. In a browser, select text normally, or use the grey row box at the top of each " +
      "application: click it, press Ctrl+A, then Ctrl+C, and paste into the Decisions sheet.",
    { size: 9.5, color: MUTED },
  );

  // ---- one application per page group ----
  const known = new Set(["id", "user_id", "complete", ...QUESTION_COLUMNS, ...PROFILE_FIELDS.map(([c]) => c)]);
  rows.forEach((row, index) => {
    const name = [row.preferred_first_name, row.last_name].filter(isFilled).join(" ") || "(no name)";
    w.runningHeader = `${name} — ${String(row.id)}`;
    w.newPage(); // every application starts a fresh page

    const barH = 38;
    w.page.drawRectangle({ x: MARGIN, y: w.y - barH, width: CONTENT_W, height: barH, color: BAR });
    const title = w.clean(fonts.bold, name);
    w.page.drawText(title, { x: MARGIN + 12, y: w.y - 24, size: 16, font: fonts.bold, color: rgb(1, 1, 1) });
    const counter = `Application ${index + 1} of ${rows.length}`;
    w.page.drawText(counter, {
      x: PAGE_W - MARGIN - 12 - w.width(fonts.regular, counter, 10),
      y: w.y - 23,
      size: 10,
      font: fonts.regular,
      color: rgb(0.85, 0.89, 1),
    });
    w.y -= barH + 10;

    // Decisions-sheet row: copy button + a selectable fallback box.
    const requestedAtText = info.requestedAt.toISOString().replace("T", " ").slice(0, 19);
    const cells = decisionsRow(row, info.requestedBy, requestedAtText);
    w.rowButton(MARGIN, w.y - 18, cells, 7);
    w.page.drawText("Pastes across the Decisions sheet columns (tab-separated).", {
      x: MARGIN + 208,
      y: w.y - 12,
      size: 8,
      font: fonts.regular,
      color: MUTED,
    });
    w.y -= 18 + 6;
    w.page.drawText("Row text (if the button does nothing: click the box, Ctrl+A, Ctrl+C):", {
      x: MARGIN,
      y: w.y - 8,
      size: 7.5,
      font: fonts.regular,
      color: MUTED,
    });
    w.y -= 11;
    w.textBox(MARGIN, w.y - 14, CONTENT_W, 14, cells.join(ROW_DELIMITER));
    w.y -= 14 + 6;

    if (row.complete !== true) {
      w.field(
        "INCOMPLETE APPLICATION",
        "This application has not been marked complete.",
      );
    }

    w.field("application_id", String(row.id ?? ""), { mono: true, copy: true });
    w.field("user_id", formatValue("user_id", row.user_id), { mono: true, copy: true });

    w.sectionBar("Profile");
    for (const [column, label] of PROFILE_FIELDS) {
      if (column in row) w.field(label, formatValue(column, row[column]), { copy: true });
    }
    const extra = Object.keys(row).filter((c) => !known.has(c));
    if (extra.length) {
      w.sectionBar("Other fields");
      for (const column of extra) w.field(column, formatValue(column, row[column]), { copy: true });
    }

    w.sectionBar("Application questions");
    for (const q of QUESTIONS) {
      const value = row[`application_question_${q.n}`];
      w.question(q, typeof value === "string" ? value : null);
    }
  });

  if (rows.length === 0) {
    w.y -= 20;
    w.text(
      info.showIncomplete
        ? "No applications matched this request."
        : "No completed applications matched this request.",
      { font: fonts.bold, size: 12 },
    );
  }

  // ---- footers: "Page X of Y" on every page ----
  const total = w.pages.length;
  w.pages.forEach((page, i) => {
    page.drawLine({
      start: { x: MARGIN, y: FOOTER_Y + 12 },
      end: { x: PAGE_W - MARGIN, y: FOOTER_Y + 12 },
      thickness: 0.4,
      color: LIGHT_LINE,
    });
    page.drawText("MakeSB 2027 — Applications export — CONFIDENTIAL", {
      x: MARGIN,
      y: FOOTER_Y,
      size: 8,
      font: fonts.regular,
      color: MUTED,
    });
    const label = `Page ${i + 1} of ${total}`;
    page.drawText(label, {
      x: PAGE_W - MARGIN - w.width(fonts.regular, label, 8),
      y: FOOTER_Y,
      size: 8,
      font: fonts.regular,
      color: MUTED,
    });
  });

  w.finishForm();
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, pages: total, replacedCharacters: w.replaced };
}

// ---- handler --------------------------------------------------------------

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

Deno.serve(async (request: globalThis.Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return json({ error: "Send a POST with a JSON body." }, 405);

  try {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      throw new HttpError(400, "The request body must be JSON.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "The request body must be a JSON object.");
    }

    // 1. Authenticate: the caller must know this project's secret key.
    const provided = typeof body.secret_key === "string" ? body.secret_key.trim() : "";
    let authorized = false;
    if (provided) {
      for (const secret of acceptedSecrets()) {
        if (await safeEqual(provided, secret)) authorized = true;
      }
    }
    if (!authorized) throw new HttpError(401, "Invalid or missing secret_key.");

    const url = Deno.env.get("SUPABASE_URL");
    const dbKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? provided;
    if (!url) throw new HttpError(500, "SUPABASE_URL is not set for this function.");
    const db = createClient(url, dbKey, { auth: { persistSession: false, autoRefreshToken: false } });

    // 2. Learn the real columns (the production table may have extras).
    const { data: probe, error: probeError } = await db.from(TABLE).select("*").limit(1);
    if (probeError) {
      throw new HttpError(
        500,
        `Couldn't read the "${TABLE}" table on this project/branch: ${probeError.message}`,
      );
    }
    const columns = new Set<string>(probe && probe.length ? Object.keys(probe[0]) : FALLBACK_COLUMNS);

    // 3. Validate the rest of the request.
    const req = parseRequest(body, columns);

    // 4. Read, build, deliver.
    const requestedAt = new Date();
    const { rows, matchedCount, completeTotal, incompleteTotal } = await loadApplications(db, req);
    const { bytes, pages, replacedCharacters } = await buildPdf(rows, {
      requestedAt,
      requestedBy: req.requestedBy,
      filters: req.filters,
      sorting: req.sorting,
      showIncomplete: req.showIncomplete,
      limit: req.limit,
      offset: req.offset,
      matchedCount,
      completeTotal,
      incompleteTotal,
      source: new URL(url).host,
    });

    // Audit trail in the function logs (no applicant data, only the request).
    console.log(
      JSON.stringify({
        event: "applications_export",
        requestedBy: req.requestedBy,
        requestedAt: requestedAt.toISOString(),
        filters: req.filters,
        sorting: req.sorting,
        showIncomplete: req.showIncomplete,
        included: rows.length,
        pages,
        output: req.output,
      }),
    );

    const stamp = requestedAt.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    const filename = `applications-${stamp}.pdf`;
    const summary = {
      ok: true,
      filename,
      applications_included: rows.length,
      complete_matching: completeTotal,
      incomplete_matching: incompleteTotal,
      incomplete_excluded: req.showIncomplete ? 0 : incompleteTotal,
      show_incomplete: req.showIncomplete,
      pages,
      characters_replaced_with_question_mark: replacedCharacters,
    };

    if (req.output === "pdf") {
      return new Response(bytes, {
        status: 200,
        headers: {
          ...CORS,
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${filename}"`,
        },
      });
    }

    if (req.output === "base64") {
      return json({ ...summary, pdf_base64: bytesToBase64(bytes) });
    }

    // "link": store in a private bucket and hand back a short-lived signed URL.
    const created = await db.storage.createBucket(EXPORT_BUCKET, { public: false });
    if (created.error && !/already exists|duplicate/i.test(created.error.message)) {
      throw new HttpError(500, `Couldn't create the export bucket: ${created.error.message}`);
    }
    const path = `${stamp}-${crypto.randomUUID().slice(0, 8)}-${filename}`;
    const upload = await db.storage
      .from(EXPORT_BUCKET)
      .upload(path, bytes, { contentType: "application/pdf", upsert: false });
    if (upload.error) throw new HttpError(500, `Couldn't store the PDF: ${upload.error.message}`);
    const signed = await db.storage
      .from(EXPORT_BUCKET)
      .createSignedUrl(path, req.linkExpiresInSeconds, { download: filename });
    if (signed.error || !signed.data) {
      throw new HttpError(500, `Couldn't create the download link: ${signed.error?.message ?? "unknown error"}`);
    }
    return json({
      ...summary,
      download_url: signed.data.signedUrl,
      link_expires_in_seconds: req.linkExpiresInSeconds,
      stored_at: `${EXPORT_BUCKET}/${path}`,
      note: "The PDF is also stored in the private storage bucket above. Delete it there when you are done.",
    });
  } catch (error) {
    if (error instanceof HttpError) return json({ ok: false, error: error.message }, error.status);
    console.error("export-applications-pdf failed:", error);
    return json({ ok: false, error: "Unexpected error. Check the function logs." }, 500);
  }
});
