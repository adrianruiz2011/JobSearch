import assert from "node:assert";
import { formatTailoredResumeFilename } from "../dist/services/resumeEngine.js";

console.log("=== Tailored Resume Filename Verification Suite ===\n");

// 1. User's exact prompt example:
// JoseAdrianRuiz_Company_date -> JoseAdrianRuiz_GeneralMotors_20261124.pdf
const dateNov24 = new Date(2026, 10, 24); // Month is 0-indexed, 10 = November
const gmFilename = formatTailoredResumeFilename("Jose Adrian Ruiz", "General Motors", dateNov24);
console.log("1. User Example (General Motors, Nov 24, 2026):", gmFilename);
assert.strictEqual(gmFilename, "JoseAdrianRuiz_GeneralMotors_20261124.pdf", "Should exactly match JoseAdrianRuiz_GeneralMotors_20261124.pdf");

// 2. Full name from perfil.json: "Jose Adrian Ruiz Diaz"
const gmWithFullName = formatTailoredResumeFilename("Jose Adrian Ruiz Diaz", "General Motors", dateNov24);
console.log("2. Full Name from perfil.json (General Motors):", gmWithFullName);
assert.strictEqual(gmWithFullName, "JoseAdrianRuiz_GeneralMotors_20261124.pdf", "Should normalize to JoseAdrianRuiz");

// 3. Various company names from real job postings
const testCompanies = [
  { company: "Danfoss", expected: "JoseAdrianRuiz_Danfoss_20261124.pdf" },
  { company: "Siemens Digital Industries Software", expected: "JoseAdrianRuiz_SiemensDigitalIndustriesSoftware_20261124.pdf" },
  { company: "PwC", expected: "JoseAdrianRuiz_PwC_20261124.pdf" },
  { company: "EY", expected: "JoseAdrianRuiz_EY_20261124.pdf" },
  { company: "BDO USA", expected: "JoseAdrianRuiz_BDOUSA_20261124.pdf" },
  { company: "Penumbra, Inc.", expected: "JoseAdrianRuiz_PenumbraInc_20261124.pdf" },
  { company: "Eli Lilly and Company", expected: "JoseAdrianRuiz_EliLillyAndCompany_20261124.pdf" },
  { company: "Kohl's", expected: "JoseAdrianRuiz_Kohls_20261124.pdf" },
  { company: "A+W Software North America", expected: "JoseAdrianRuiz_AWSoftwareNorthAmerica_20261124.pdf" },
  { company: "RTX", expected: "JoseAdrianRuiz_RTX_20261124.pdf" },
];

console.log("\n3. Enterprise Company Name Sanitization:");
for (const tc of testCompanies) {
  const result = formatTailoredResumeFilename("Jose Adrian Ruiz", tc.company, dateNov24);
  console.log(`   ${tc.company} -> ${result}`);
  assert.strictEqual(result, tc.expected, `Mismatch for company: ${tc.company}`);
}

// 4. Default fallbacks
const defaultResult = formatTailoredResumeFilename(undefined, undefined, dateNov24);
console.log("\n4. Default fallback (undefined candidate and company):", defaultResult);
assert.strictEqual(defaultResult, "JoseAdrianRuiz_Company_20261124.pdf");

console.log("\n✅ All Tailored Resume Filename Tests Passed Successfully!");
