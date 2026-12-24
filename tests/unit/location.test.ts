import assert from "node:assert/strict";
import { test } from "node:test";
import { assessLocation, isNI, isROI, remoteEligibleFromUK } from "../../src/lib/location";
import { emptyProfile } from "../../src/lib/types";

const p = emptyProfile();

test("recognises Northern Ireland places and postcodes", () => {
  for (const l of ["Belfast", "Derry~Londonderry", "Lisburn, County Antrim", "BT3 9DT", "Newry, Northern Ireland", "Craigavon"]) assert.ok(isNI(l), l);
  for (const l of ["London", "Dublin", "Manchester"]) assert.ok(!isNI(l), l);
  assert.ok(isROI("Dublin, Ireland"));
  assert.ok(!isROI("Belfast, Northern Ireland"));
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
