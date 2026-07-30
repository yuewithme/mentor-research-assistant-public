import assert from "node:assert/strict";
import test from "node:test";
import {
  paddleResponseToParsedDocument,
  parsePdfWithRemotePaddleOcr,
} from "../lib/pdf/paddleocr-remote.ts";

function pdfBytes(pageCount = 2) {
  const pages = Array.from(
    { length: pageCount },
    (_value, index) => `${index + 1} 0 obj <</Type /Page>> endobj`,
  ).join("\n");
  return new TextEncoder().encode(`%PDF-1.7\n${pages}\n%%EOF`);
}

function response(pages = 2) {
  return {
    errorCode: 0,
    errorMsg: "Success",
    parser: "paddleocr-ppstructurev3",
    parserVersion: "3.7.0",
    result: {
      layoutParsingResults: Array.from({ length: pages }, (_value, index) => ({
        prunedResult: {
          parsing_res_list:
            index === 0
              ? [
                  {
                    block_bbox: [1, 2, 30, 40],
                    block_label: "doc_title",
                    block_content: "Exact paper title",
                  },
                ]
              : [],
        },
        markdown: { text: index === 0 ? "# Exact paper title" : "Exact method" },
      })),
    },
  };
}

test("maps a remote PaddleOCR page contract into grounded PDF pages", async () => {
  let request;
  const document = await parsePdfWithRemotePaddleOcr({
    bytes: pdfBytes(),
    fileName: "paper.pdf",
    baseUrl: "https://parser.example.test/api",
    apiKey: "secret",
    parserVersion: "1.6",
    fetcher: async (url, init) => {
      request = { url, init, body: JSON.parse(init.body) };
      return Response.json(response());
    },
  });

  assert.equal(request.url, "https://parser.example.test/api/layout-parsing");
  assert.equal(request.init.headers.Authorization, "Bearer secret");
  assert.match(request.init.headers["X-Idempotency-Key"], /^pdf:[a-f0-9]{64}:/);
  assert.equal(request.body.fileType, 0);
  assert.equal(request.body.restructurePages, false);
  assert.equal(request.body.returnMarkdownImages, false);
  assert.equal(request.body.visualize, false);
  assert.equal("apiKey" in request.body, false);
  assert.equal(document.parser, "paddleocr-ppstructurev3");
  assert.equal(document.parserVersion, "3.7.0");
  assert.equal(document.pageCount, 2);
  assert.equal(document.pages[0].text, "Exact paper title");
  assert.deepEqual(document.pages[0].blocks[0].bbox, {
    left: 1,
    top: 2,
    right: 30,
    bottom: 40,
  });
  assert.equal(document.pages[1].text, "Exact method");
  assert.match(document.sourceSha256, /^[a-f0-9]{64}$/);
});

test("rejects the default ten-page server truncation instead of claiming full parsing", () => {
  assert.throws(
    () =>
      paddleResponseToParsedDocument({
        response: response(10),
        fileName: "long-paper.pdf",
        sourceSha256: "a".repeat(64),
        expectedPageCount: 12,
        parserVersion: "1.6",
      }),
    /page-limit/,
  );
});

test("fails closed on service errors and text-free responses", () => {
  assert.throws(
    () =>
      paddleResponseToParsedDocument({
        response: { ...response(), errorCode: 5, errorMsg: "failed" },
        fileName: "paper.pdf",
        sourceSha256: "a".repeat(64),
        expectedPageCount: 2,
      }),
    /returned error 5/,
  );
  const empty = response(1);
  empty.result.layoutParsingResults[0].prunedResult.parsing_res_list = [];
  empty.result.layoutParsingResults[0].markdown.text = "";
  assert.throws(
    () =>
      paddleResponseToParsedDocument({
        response: empty,
        fileName: "paper.pdf",
        sourceSha256: "a".repeat(64),
        expectedPageCount: 1,
      }),
    /no extractable text/,
  );
});

test("does not blindly retry an ambiguous remote failure", async () => {
  let calls = 0;
  await assert.rejects(
    parsePdfWithRemotePaddleOcr({
      bytes: pdfBytes(1),
      fileName: "paper.pdf",
      baseUrl: "https://parser.example.test",
      fetcher: async () => {
        calls += 1;
        throw new Error("connection reset");
      },
    }),
    /connection reset/,
  );
  assert.equal(calls, 1);
});
