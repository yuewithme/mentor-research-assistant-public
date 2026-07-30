# Remote PaddleOCR parsing and Qwen reading

The application does not run a document model on the user's machine. It sends
a legally acquired PDF through an encrypted SSH tunnel to an existing
PaddleOCR 3.7 / PP-StructureV3 CPU service, normalizes the page results, and
then uses Qwen for grounded reading. It never sends email.

## 1. Architecture

```text
local PDF -> SHA-256/page check -> SSH tunnel -> cloud PP-StructureV3
          -> page blocks/text/bboxes -> local artifact -> Qwen reading
```

The cloud parser binds to `127.0.0.1:18100` on the server. Its public Nginx
route explicitly rejects `/api/parser/`, so uploaded papers never traverse the
public web endpoint.

## 2. Start the SSH tunnel

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start-paddle-tunnel.ps1 `
  -SshTarget "ubuntu@YOUR_SERVER" `
  -IdentityFile "$env:USERPROFILE\.ssh\YOUR_KEY.pem"
```

The tunnel maps local `127.0.0.1:18100` to the same loopback port on the cloud
host. The script uses `ExitOnForwardFailure`, host-key checking, and keepalive
options. It starts a hidden monitor process, automatically relaunches SSH after
a disconnect, and reports both monitor and current SSH process IDs.

## 3. Configure the parser

```dotenv
PADDLEOCR_BASE_URL=http://127.0.0.1:18100/api/parser
PADDLEOCR_API_KEY=
PADDLEOCR_PARSER_VERSION=3.7.0
PADDLEOCR_TIMEOUT_SECONDS=900
```

No parser API key is required because the endpoint is reachable only through
the authenticated SSH tunnel. Never expose the server loopback port publicly.

## 4. Parse a PDF remotely

```powershell
npm run paper:parse -- `
  .\tmp\pdfs\paper.pdf `
  .\tmp\pdfs\paper.paddleocr.json
```

The normalized artifact records:

- the local PDF SHA-256 and file name;
- the parser name and server-reported PaddleOCR version;
- contiguous one-indexed pages;
- block types, verbatim text, and bounding boxes;
- empty-page warnings.

The client sends a deterministic idempotency key. It does not blindly retry a
timed-out request because the remote computation may already have completed.
It also rejects a response whose page count differs from the local PDF.

## 5. Run Qwen segmented reading

```powershell
npm run paper:read -- `
  .\tmp\pdfs\paper.paddleocr.json `
  .\tmp\pdfs\paper.reading.json `
  "Paper title"
```

The reader chunks only at page boundaries. Every observation is checked
against the cited page before synthesis. Invalid or paraphrased excerpts are
excluded.

PP-StructureV3 identifies figure regions and captions, but it is not a
scientific-figure reasoning model. A figure block with little or no extracted
text must remain marked for human review; the system must not claim that Qwen
understood the figure solely from OCR output.

## 6. Review and import

```powershell
npm run mentorctl -- workflow import-reading `
  --state .\.project\local\workflow.json `
  --paper-id <paper-id> `
  --parsed .\tmp\pdfs\paper.paddleocr.json `
  --reading .\tmp\pdfs\paper.reading.json `
  --confirm "IMPORT VERIFIED READING"
```

The API repeats the artifact, PDF hash, registered-PDF hash, page, and verbatim
evidence checks. It does not start profile, question, draft, or email actions.
