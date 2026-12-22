/**
 * Asset module declarations.
 *
 * These let TypeScript check imports before the app exists. When the Next.js
 * app is scaffolded, replace this with the framework's generated types.
 */

declare module "*.css";
declare module "*.module.css" {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}

declare module "*.svg" {
  const src: string;
  export default src;
}
