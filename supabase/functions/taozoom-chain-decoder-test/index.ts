Deno.serve(() => Response.json({ error: "Test endpoint retired" }, { status: 410 }));
