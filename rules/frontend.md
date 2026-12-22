# Frontend rules

Normative for `apps/web` and any user-facing surface.

## 1. Server-first

- Default to React Server Components. Add `"use client"` only at the smallest interactive leaf.
- Data fetching happens on the server or through TanStack Query in a client boundary. Never both for the same data without a hydration contract.
- Do not pass a whole server object into a client component. Select the fields the client needs.
- Route handlers are for the browser and external callers, not for internal server-to-server calls. Call the service directly.
- Never import server-only code into a client module. Use `server-only` or separate files.

## 2. `useEffect` is banned by default

Do not use `useEffect` for:

- data fetching
- deriving state from props or other state
- syncing state between components
- responding to an event
- reading a value that could be computed during render
- subscribing to a store when `useSyncExternalStore` exists

Allowed only when all of the following hold:

1. It wraps an imperative browser API that has no declarative alternative (for example a canvas renderer, a third-party map, focus management on a dialog, or a measured DOM node).
2. The behaviour is isolated in a named hook that returns a clean imperative API.
3. The effect has a correct dependency list, cleanup and a test.
4. The pull request explains why a declarative alternative is not possible.

A ticking countdown is **not** an effect. Use one shared clock:

```ts
// A single module-level clock; components subscribe with useSyncExternalStore.
// Never store "seconds remaining" in state. Derive it from expiresAt.
const subscribe = (onChange: () => void) => {
  const id = setInterval(onChange, 1_000);
  return () => clearInterval(id);
};

const getSnapshot = () => Math.floor(Date.now() / 1_000);

export const useNowSeconds = () =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
```

The server and client must agree on the initial snapshot to avoid hydration drift. Render the absolute expiry first; enhance to a live countdown after hydration.

## 3. TanStack Query

- TanStack Query owns **server state**. Do not copy query data into `useState`.
- Query keys are arrays with a stable prefix: `["market", mint]`, `["markets", { state, cursor }]`.
- Query functions are plain async functions in a `queries/` module, not inline closures with hidden dependencies.
- Set `staleTime` deliberately per resource. Market lifecycle data is short-lived; archive data can be long-lived.
- Mutations invalidate the narrowest key that changed. Do not invalidate the world.
- Prefetch on the server where it removes a waterfall. Hydrate with `dehydrate`/`HydrationBoundary`.
- Do not poll faster than the underlying truth changes. Expiry countdowns are local clock ticks, not network polls.
- Retries are bounded and disabled for non-idempotent operations.
- Errors are rendered as states, not thrown into the void.

## 4. State placement

Use the narrowest state that works:

1. URL for navigation, filters, sorting and shareable market views.
2. Server for persisted data.
3. TanStack Query for remote server state in client components.
4. Local component state for ephemeral UI.
5. Context only for cross-tree UI concerns (theme, wallet session, clock). Never for server data.

No global client store unless a written decision record justifies it.

## 5. Forms and wallet flows

- Validate on the server. Client validation is a convenience.
- A wallet signature is a user action, not a background effect.
- Show the exact market, amount, expiry, fee split and settlement policy before a signature.
- Disable actions based on explicit state, not optimistic assumptions.
- Every transaction has pending, confirmed, failed and timeout states.
- A timeout is not a failure. Reconcile by signature before offering a retry.

## 6. Visual rules

- Use the tokens in `design/tokens.css`. No raw hex values in components.
- Onest is the only product typeface. Numeric data uses tabular figures.
- Do not use colour alone to communicate state. Pair it with a label and an icon.
- Every market shows its trust badge and absolute expiry.
- No fake urgency, no invented countdowns, no "last chance" copy.
- Meme content is the visual focus; chrome stays quiet.
- Honour `prefers-reduced-motion`.
- Meet WCAG 2.2 AA: contrast, focus visibility, keyboard access, labels and error association.

## 7. Performance

- Keep the client bundle small. A market page should not ship an AMM SDK unless the user is trading.
- Use `next/font` to self-host Onest; no runtime Google Fonts request.
- Optimise meme media: fixed aspect boxes, lazy loading below the fold, no layout shift.
- Avoid client-side waterfalls. Parallelise independent fetches.
- Measure before adding caching layers. Redis is not a default dependency.

## 8. Content safety

- Render user-supplied text as text, never as HTML.
- Sanitise any rich content. Treat metadata and image URLs as untrusted.
- Do not hotlink arbitrary remote images; proxy or rehost with size and type limits.
- Provide report and takedown paths. Verification of a meme is not endorsement.
