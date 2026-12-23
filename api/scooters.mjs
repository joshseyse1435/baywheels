// Live Lime scooter positions in San Francisco. Lime's feed can't be read from a browser (no CORS), so this passes it on.
// SF's permit requires the feed to be open: "The public shall be allowed to use, modify, and share the data from the API
// without restriction beyond attribution" (FY25-26 permit, Appendix 3). Vehicle ids are dropped: nobody needs them.
export const FEED = 'https://data.lime.bike/api/partners/v2/gbfs/san_francisco/free_bike_status';

export async function read() {
  const r = await fetch(FEED, {signal: AbortSignal.timeout(8000)});
  if (!r.ok) throw new Error('Lime feed answered ' + r.status);
  const d = await r.json();
  const ok = b => !b.is_disabled && !b.is_reserved && b.vehicle_type === 'scooter' && Number.isFinite(b.lat) && Number.isFinite(b.lon)
    && b.lat > 37.70 && b.lat < 37.84 && b.lon > -122.52 && b.lon < -122.35;
  return {source: 'Lime', at: d.last_updated, scooters: d.data.bikes.filter(ok).map(b => [b.lon, b.lat, Math.round(b.current_range_meters || 0)])};
}

export async function GET() {
  try {
    return Response.json(await read(), {headers: {'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=30'}});
  } catch {
    return Response.json({error: 'The scooter feed is not answering'}, {status: 502, headers: {'Cache-Control': 'no-store'}});
  }
}
