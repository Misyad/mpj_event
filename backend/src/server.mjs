import http from "node:http"

const port = Number(process.env.PORT || 4000)
const RETIRED_MESSAGE = "Legacy MPJ Event API has been retired; use the Laravel api-event service"

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  })
  res.end(JSON.stringify(body))
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1")
  const pathname = url.pathname.replace(/\/+$/, "") || "/"

  if (req.method === "GET" && pathname === "/health") {
    return sendJson(res, 200, {
      ok: true,
      service: "mpj-event-api-legacy",
      status: "retired",
      replacement: "api-event",
      timestamp: new Date().toISOString(),
    })
  }

  return sendJson(res, 410, {
    ok: false,
    error: RETIRED_MESSAGE,
  })
})

server.listen(port, "0.0.0.0", () => {
  console.log(`Retired MPJ Event API tombstone listening on http://0.0.0.0:${port}`)
})
