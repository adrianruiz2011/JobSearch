import { detectWorkplaceType } from "../dist/services/workplace.js";
import assert from "node:assert";

console.log("=== Workplace Detection Verification Suite ===\n");

// 1. Danfoss role (from user request)
const danfossTitle = "Analyst, Manufacturing IT/OT Systems";
const danfossLocation = "Utica, NY";
const danfossDesc = `
As our new Analyst, MFG Services Build Delivery, you will be the critical link between our global IT infrastructure and our real-world manufacturing operations, ensuring the technology that runs our factories is seamless, smart, and secure.
This is a role for a hands-on innovator who wants to make a global impact. You will travel the world, working side-by-side with a highly skilled team of architects and engineers to implement the cutting-edge MES and automation systems that power our smart factories.
Provide critical hands-on and remote IT support for our manufacturing sites across the globe, ensuring our systems are always running at their best.
4+ years of hands-on IT experience directly supporting manufacturing and shop floor systems.
The ability and willingness to travel internationally up to 40 days per year to support global projects.
`;

const danfossDetected = detectWorkplaceType(danfossTitle, danfossLocation, danfossDesc);
console.log("1. Danfoss (clean call):", danfossDetected);
assert.strictEqual(danfossDetected, "On-site", "Danfoss should be detected as On-site");

// 2. Danfoss role even if passed rawType="Remote" (simulating contaminated search card)
const danfossTainted = detectWorkplaceType(danfossTitle, danfossLocation, danfossDesc, "Remote");
console.log("2. Danfoss (with rawType=Remote from search card):", danfossTainted);
assert.strictEqual(danfossTainted, "On-site", "Danfoss in Utica, NY with manufacturing description must NOT be Remote");

// 3. Collins Aerospace (Onsite) role
const collinsDetected = detectWorkplaceType(
  "Manufacturing Engineering Manager (Onsite)",
  "San Marcos, TX",
  "Collins Aerospace is seeking a Manufacturing Engineering Manager (Onsite) to lead plant operations."
);
console.log("3. Collins (Onsite in title):", collinsDetected);
assert.strictEqual(collinsDetected, "On-site", "Title (Onsite) must be On-site");

// 4. Authentic Remote role (Viant Medical)
const viantDetected = detectWorkplaceType(
  "Information Technology Manager (IQMS)",
  "Foxborough, MA",
  "This is a 100% remote position. Candidate works from home anywhere in the United States."
);
console.log("4. Viant Medical (100% remote header):", viantDetected);
assert.strictEqual(viantDetected, "Remote", "100% remote description must be Remote");

// 5. Authentic Remote role with location "Remote"
const dexcomDetected = detectWorkplaceType(
  "Digital Factory Software Systems Engineer",
  "Remote",
  "Support smart factory deployments across US sites from your home office."
);
console.log("5. Dexcom (location=Remote):", dexcomDetected);
assert.strictEqual(dexcomDetected, "Remote", "Location Remote must be Remote");

// 6. Generic Physical Location without remote indicators
const genericPlant = detectWorkplaceType(
  "Controls Engineer",
  "Detroit, MI",
  "Responsible for PLC and SCADA programming on the automotive assembly plant floor."
);
console.log("6. Controls Engineer (Detroit, MI plant):", genericPlant);
assert.strictEqual(genericPlant, "On-site", "Detroit plant role must be On-site");

console.log("\n✅ All 6 Workplace Type Detection Tests Passed Successfully!");
