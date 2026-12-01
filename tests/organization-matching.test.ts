import assert from "node:assert/strict";
import test from "node:test";
import { findOrganizationMatch } from "../src/lib/organization-matching";

const clients = [
  { id: "mra", name: "Malawi Revenue Authority", company: "Malawi Revenue Authority" },
  { id: "escom", name: "ESCOM Limited", company: "ESCOM Limited" },
  { id: "ppda", name: "PPDA", company: "Public Procurement and Disposal of Assets Authority" },
  { id: "education", name: "Ministry of Education", company: "Ministry of Education" },
];

test("matches known company aliases", () => {
  assert.equal(findOrganizationMatch("MRA", clients)?.id, "mra");
  assert.equal(findOrganizationMatch("PPDA", clients)?.id, "ppda");
});

test("matches an existing client when BidAF adds an office or branch suffix", () => {
  assert.equal(findOrganizationMatch("Malawi Revenue Authority Head Office", clients)?.id, "mra");
  assert.equal(
    findOrganizationMatch("Electricity Supply Corporation of Malawi (ESCOM) Headquarters", clients)
      ?.id,
    "escom",
  );
});

test("does not merge unrelated organizations", () => {
  assert.equal(findOrganizationMatch("Ministry of Health", clients), null);
});

test("does not guess when extended-name matching is ambiguous", () => {
  const duplicates = [
    { id: "one", name: "Central Region Water Board" },
    { id: "two", name: "Central Region Water Board" },
  ];
  assert.equal(findOrganizationMatch("Central Region Water Board Headquarters", duplicates), null);
});
