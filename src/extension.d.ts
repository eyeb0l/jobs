// The server only consumes the text overload of this standalone Chrome module.
declare module "*/extension/advert.js" {
  export function advertNotices(lines: readonly string[]): boolean;
}
