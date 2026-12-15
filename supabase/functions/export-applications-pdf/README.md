# export-applications-pdf

Supabase Edge Function that exports complete applications (questions 1-4 filled
in) from the `applications` table as one PDF: a cover page (when, who, filters),
then each application on its own page(s). There is no website access; an admin
runs it from the Supabase dashboard (Edge Functions -> export-applications-pdf
-> Test), or with a POST that carries the project's secret key.

The code holds no secrets. It refuses any request whose `secret_key` is not this
project's own service-role/secret key (or the optional `EXPORT_SECRET_KEY`
function secret).

## Request body (JSON)

```json
{
  "secret_key": "<this project's secret key>",
  "requestedBy": "Jane Admin",
  "filters": { "age": 19 },
  "sorting": { "column": "last_name", "direction": "asc" },
  "limit": 50,
  "offset": 0,
  "output": "link"
}
```

Only `secret_key` and `requestedBy` are required. See the comment at the top of
`index.ts` for filter operators (`null`, lists, `gte`, `ilike`, ...), sorting,
batching with `limit`/`offset` (edge functions get ~2 s of CPU), and `output`
(`link` = signed download URL, `base64`, or raw `pdf`).

The "Copy" buttons in the PDF only work in Adobe Acrobat / Reader. Every
application also has a grey row box (click, Ctrl+A, Ctrl+C) that works in any
viewer; it is tab-separated so it pastes across the Decisions sheet columns.

The PDF contains personal data. With `output: "link"` it is also stored in the
private `application-exports` storage bucket (created on first use); delete
files there when done.

No database migration is needed: the function only reads `applications` and
creates its storage bucket at runtime.
