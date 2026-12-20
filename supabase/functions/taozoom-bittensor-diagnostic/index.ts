Deno.serve(() => new Response(JSON.stringify({ error: "diagnostic_closed" }), { status: 410, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
