Deno.serve((_req: Request) => {
  return Response.json(
    { error: "Discord integration has been retired for TaoZoom." },
    { status: 410, headers: { "Cache-Control": "no-store" } }
  );
});