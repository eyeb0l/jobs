import assert from "node:assert/strict";
import { test } from "node:test";
import { assessLocation, classifyJobLocation, isNI, isROI, remoteEligibleFromUK } from "../../src/lib/location";
import { emptyProfile } from "../../src/lib/types";

const p = emptyProfile();

test("recognises Northern Ireland places and postcodes", () => {
  for (const l of ["Belfast", "Derry~Londonderry", "Lisburn, County Antrim", "BT3 9DT", "Newry, Northern Ireland", "Craigavon"]) assert.ok(isNI(l), l);
  for (const l of ["London", "Dublin", "Manchester"]) assert.ok(!isNI(l), l);
  assert.ok(isROI("Dublin, Ireland"));
  for (const l of ["Belfast, Northern Ireland", "Northern Ireland", "N Ireland", "N. Ireland", "Remote (NI)"]) assert.ok(isNI(l) && !isROI(l), l);
  for (const l of ["Anywhere in Ireland", "Within Ireland", "Ireland"]) assert.ok(isROI(l) && !isNI(l), l);
});

test("remote eligibility from the UK", () => {
  assert.ok(remoteEligibleFromUK({ remoteRegions: ["Worldwide"], location: null }).ok);
  assert.ok(remoteEligibleFromUK({ remoteRegions: ["UK"], location: null }).ok);
  assert.ok(remoteEligibleFromUK({ remoteRegions: ["Europe"], location: null }).ok);
  assert.ok(remoteEligibleFromUK({ remoteRegions: [], location: "Remote" }).ok);
  assert.ok(!remoteEligibleFromUK({ remoteRegions: ["USA"], location: null }).ok);
  assert.ok(!remoteEligibleFromUK({ remoteRegions: ["Ghana", "Kenya"], location: null }).ok);
  assert.ok(!remoteEligibleFromUK({ remoteRegions: [], location: "Remote - US only" }).ok);
});

test("location filter uses only the user's own preferences", () => {
  assert.equal(assessLocation({ remote: "onsite", location: "Belfast" }, p, { includeROI: false }).ok, true);
  assert.equal(assessLocation({ remote: "hybrid", location: "London" }, p, { includeROI: false }).ok, false);
  assert.equal(assessLocation({ remote: "hybrid", location: "London" }, { ...p, willingToRelocate: true }, { includeROI: false }).ok, true);
  assert.equal(assessLocation({ remote: "onsite", location: "Dublin" }, p, { includeROI: true }).ok, true);
  assert.equal(assessLocation({ remote: "remote", location: "Remote (UK)", remoteRegions: ["UK"] }, p, { includeROI: false }).ok, true);
  assert.equal(assessLocation({ remote: "onsite", location: "Belfast" }, { ...p, workModes: ["remote"] }, { includeROI: false }).ok, false);
  assert.equal(assessLocation({ remote: "unknown", location: null }, p, { includeROI: false }).ok, true);
});

test("relocation places accept jobs inside them and rule out the rest", () => {
  const verdict = (location: string, relocationLocations: string[]) =>
    assessLocation({ remote: "onsite", location }, { ...p, relocation: "seeking", relocationLocations }, { includeROI: false }).relocation;
  assert.equal(verdict("Glasgow", ["Scotland"]), "target");
  assert.equal(verdict("Cork, Ireland", ["Republic of Ireland"]), "target");
  assert.equal(verdict("London", ["UK"]), "target");
  for (const location of ["New York, NY", "Sydney, Australia"]) assert.equal(verdict(location, ["UK", "Ireland"]), "none", location);
  assert.equal(verdict("New York, NY", []), "open");
});

test("a remote job limited to the EU or the Republic of Ireland isn't open to everyone in the UK", () => {
  const verdict = (location: string, relocationLocations: string[] | null, includeROI = false, rest = {}) => {
    const profile = { ...p, relocation: relocationLocations ? "open" as const : "no" as const, relocationLocations: relocationLocations ?? [], ...rest };
    const v = classifyJobLocation({ remote: "remote", location }, profile, { includeROI });
    return [v.kind, v.ok, v.relocation, v.target];
  };
  const eligible = ["remote", true, "none", null];
  const barred = ["remote", false, "none", null];
  for (const wide of ["Remote (Europe)", "Remote (EMEA)", "Remote (Worldwide)", "Remote (GMT ±2)", "Remote (UK & Ireland)", "Remote (UK, USA)", "Remote (EU time zones)", "Remote"]) {
    assert.deepEqual(verdict(wide, null), eligible, wide);
  }
  for (const eu of ["Remote (EU only)", "Remote (European Union)", "Remote - EU", "Remote (EU/EEA)"]) {
    assert.deepEqual(verdict(eu, null), barred, eu);
    assert.deepEqual(verdict(eu, null, true), barred, eu);
    assert.deepEqual(verdict(eu, ["Edinburgh"]), barred, eu);
    for (const place of ["EU", "Germany", "Berlin", "Dublin"]) assert.deepEqual(verdict(eu, [place]), ["remote", true, "target", place], `${eu} for ${place}`);
    assert.deepEqual(verdict(eu, []), ["remote", true, "open", null], eu);
  }
  // EEA includes Norway, Iceland and Liechtenstein alongside EU states; EU-only does not.
  for (const eea of ["Remote (EEA)", "Remote (European Economic Area)", "Remote (EU/EEA)"]) {
    assert.deepEqual(verdict(eea, null), barred, eea);
    for (const place of ["Oslo", "Norway", "Reykjavík", "Iceland", "Liechtenstein", "Berlin"]) {
      assert.deepEqual(verdict(eea, [place]), ["remote", true, "target", place], `${eea} for ${place}`);
    }
    assert.deepEqual(verdict(eea, []), ["remote", true, "open", null], eea);
  }
  for (const place of ["Oslo", "Norway", "Reykjavík", "Iceland", "Liechtenstein"]) {
    assert.deepEqual(verdict("Remote (EU only)", [place]), barred, `EU only for ${place}`);
  }
  for (const roi of ["Remote (Republic of Ireland only)", "Remote (Ireland)", "Remote - Dublin"]) {
    assert.deepEqual(verdict(roi, null), barred, roi);
    assert.deepEqual(verdict(roi, null, true), eligible, roi);
    assert.deepEqual(verdict(roi, null, false, { locations: ["Northern Ireland", "Dublin"] }), eligible, roi);
    for (const place of ["Dublin", "Ireland"]) assert.deepEqual(verdict(roi, [place]), ["remote", true, "target", place], `${roi} for ${place}`);
    assert.deepEqual(verdict(roi, ["Berlin"]), barred, roi);
  }
  assert.deepEqual(verdict("Remote (London, Ontario)", null), barred);
  // "Anywhere" is only worldwide when nothing narrows it.
  for (const wide of ["Remote (Anywhere)", "Anywhere", "Worldwide", "Anywhere in the world", "Anywhere in Europe", "Anywhere in the UK", "Work from anywhere"]) {
    for (const places of [null, ["Leeds"], ["Berlin"]]) assert.deepEqual(verdict(wide, places), eligible, wide);
  }
  for (const [narrow, inside] of [["Remote (Anywhere in the EU)", "Germany"], ["Remote (Anywhere in the EU)", "EU"], ["Anywhere in Germany", "Berlin"], ["Anywhere (Germany)", "Berlin"], ["Remote, anywhere within Ireland", "Dublin"], ["Anywhere across the United States", "United States"], ["Anywhere, USA", "United States"]] as const) {
    assert.deepEqual(verdict(narrow, null), barred, narrow);
    assert.deepEqual(verdict(narrow, ["Leeds"]), barred, narrow);
    assert.deepEqual(verdict(narrow, [inside]), ["remote", true, "target", inside], `${narrow} for ${inside}`);
  }
});

test("each country a remote job lists is judged on its own", () => {
  const verdict = (remoteRegions: string[], place: string) => assessLocation({ remote: "remote", location: null, remoteRegions }, { ...p, relocation: "open", relocationLocations: [place] }, { includeROI: false });
  assert.equal(verdict(["Austria", "Belgium", "Germany"], "Berlin").relocation, "target");
  assert.equal(verdict(["Remote", "Austria"], "Berlin").ok, false);
  assert.deepEqual(verdict(["United States", "United Kingdom"], "Berlin"), { ok: true, reason: null, relocation: "none" });
});

test("a home place matches whole names, not part of another place's", () => {
  const local = (home: string, location: string) => classifyJobLocation({ remote: "onsite", location }, { ...p, locations: [home] }, { includeROI: false }).kind === "local";
  for (const [home, location] of [["York", "York"], ["York", "York, North Yorkshire"], ["Birmingham", "Solihull, Birmingham"], ["London", "London (ON-SITE)"], ["Leeds", "LEEDS"], ["Dublin", "Dublin"]] as const) {
    assert.ok(local(home, location), `${location} is near ${home}`);
  }
  for (const [home, location] of [
    ["York", "New York"], ["York", "New York, NY"], ["York", "York PA"], ["Birmingham", "Birmingham AL"], ["Birmingham", "Birmingham, AL 35203"], ["Birmingham", "BIRMINGHAM AL"],
    ["London", "London, Ontario"], ["London", "London ON"], ["Perth", "Perth, Australia"], ["Perth", "Perth, Western Australia"], ["Bath", "Bathgate"],
    ["Bury", "Bury St Edmunds"], ["Newcastle", "Newcastle-under-Lyme"], ["Northern Ireland", "Bangor, Gwynedd"],
  ] as const) assert.ok(!local(home, location), `${location} isn't near ${home}`);
});

test("where a search found a job counts only when the advert's own location is unfamiliar", () => {
  const verdict = (location: string, foundNear: string, place: string) => {
    const v = classifyJobLocation({ remote: "onsite", location, foundNear }, { ...p, relocation: "open", relocationLocations: [place] }, { includeROI: false });
    return [v.ok, v.relocation, v.target];
  };
  assert.deepEqual(verdict("Cardiff, Wales", "Bristol", "England"), [false, "none", null]);
  assert.deepEqual(verdict("Toronto, Canada", "Bristol", "England"), [false, "none", null]);
  assert.deepEqual(verdict("Springfield, IL", "Bristol", "England"), [false, "none", null]);
  assert.deepEqual(verdict("Bristol", "Bristol", "England"), [true, "target", "England"]);
  assert.deepEqual(verdict("Altville", "Bristol", "England"), [true, "target", "England"]);
  assert.deepEqual(verdict("United Kingdom", "Bristol", "Bristol"), [true, "open", null], "a vague location stays vague");
});
