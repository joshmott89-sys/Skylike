// The real AI function, with Google's and OpenRouter's addresses pointed at the test instead. Used only by tests/ai.mjs.
const real = globalThis.fetch;
globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  return real(u.replace(/^https:\/\/(generativelanguage\.googleapis\.com|openrouter\.ai)/, "http://localhost:9103/$1") === u ? input : u.replace(/^https:\/\//, "http://localhost:9103/"), init);
};
await import("../supabase/functions/ai/index.ts");
