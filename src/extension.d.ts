// The URL importer passes text. Chrome installs the same check in a page.
declare module "*/extension/advert.js" {
  export const ADVERT_CHECKS: number;
  export function startsRequest(sentence: string): boolean;
  export function additionalRequest(sentence: string): "response" | "delivery" | undefined;
  export function writingBackground(sentence: string): boolean;
  export function keepsToolContext(sentence: string): boolean;
  export function writingRequest(sentence: string): boolean;
  export function writingFollowUp(sentence: string, previous: string, linked?: boolean): boolean;
  type DocumentField = "file" | "textarea";
  type AdvertLabel = { text: string; field: DocumentField | null; before: string; after: string };
  interface AdvertHelp {
    visible(selector: string, captioned: string, inline: string, accountUpload: {
      selector: string;
      matches(link: URL, origin: string, attributes: string[], text: string, group: string): boolean;
    }): Iterable<{
      localName: string;
      accountLandmark?: boolean;
      documentField: DocumentField | null;
      alternate: boolean;
      before: string;
      context: readonly [string, string] | null;
      caption: readonly [string, string] | null;
      getAttribute(name: string): string | null | undefined;
    }>;
    reference(id: string): readonly [string, string];
  }
  export function advertNotices(lines: readonly string[], labels?: readonly (string | AdvertLabel)[], help?: AdvertHelp): boolean;
  export function advertNotices(): void;
}
