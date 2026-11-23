import type { ApplicationStatus } from "./types";

export type Conversation = "employer" | "agency";

// Match the advertiser, since a vacancy on an agency-run job board can be posted by an employer.
const recruitmentAgencies = new Set([
  "abacus careers", "abacus professional recruitment", "adecco", "apple recruitment",
  "black fox solutions", "brook street", "cpl", "cpl recruitment", "energis recruitment",
  "grafton recruitment", "hays", "hays recruitment", "hays specialist recruitment",
  "honeycomb jobs", "honeycomb recruitment", "kennedy recruitment", "manpower",
  "mcs group", "michael page", "page personnel",
  "randstad", "reed", "reed recruitment", "reperio human capital", "robert half",
  "staffline", "staffline recruitment", "staffline recruitment ireland", "vanrath",
]);

export function defaultConversation(company: string | null): Conversation {
  const name = (company ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/(?: (?:ltd|limited|plc|ni|uk))+$/, "");
  return recruitmentAgencies.has(name) ? "agency" : "employer";
}

export function recordsApplication(status: ApplicationStatus, conversation: Conversation, source: string) {
  // An agency can introduce someone directly to an employer without an application.
  return status === "applied" || (conversation === "employer" && status !== "preparing" && source !== "recruiter");
}
