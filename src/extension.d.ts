// The URL importer passes text. Chrome installs the same check in a page.
declare module "*/extension/advert.js" {
  export function advertNotices(lines: readonly string[], labels?: readonly string[]): boolean;
  export function advertNotices(): void;
}
