// Next.js 14 stores fetch() results in its data cache by default, and on
// Vercel that cache outlives a deployment. Without this, a guest page keeps
// showing the room prices and add-ons it read the first time, even after
// staff change them. Database reads must always be live.
export const liveFetch: typeof fetch = (input, init) => fetch(input, { ...init, cache: "no-store" });
