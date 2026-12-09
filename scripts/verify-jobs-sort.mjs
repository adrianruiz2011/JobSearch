import puppeteer from "puppeteer-core";
import assert from "node:assert";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,920"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 920 });
    await page.goto("http://10.0.0.132:3000/#jobs", { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 800));

    const loginOk = await page.evaluate(async () => {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "primary_user", secret: "2026" }),
      });
      const data = await res.json();
      return data.success;
    });
    assert.strictEqual(loginOk, true, "Login should succeed");

    await page.goto("http://10.0.0.132:3000/#jobs", { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 1500));

    const sortVal = await page.$eval("#select-sort-jobs", (el) => el.value);
    console.log("Default sort dropdown:", sortVal);
    assert.strictEqual(sortVal, "date:desc", "Default sort should be date:desc");

    const rowTimesDesc = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("#jobs-container tbody tr td[title]"))
        .map((td) => td.getAttribute("title"))
        .filter((t) => /^\d{4}-\d{2}-\d{2}T/.test(t || ""));
    });
    console.log("First 5 timestamps (newest first):", rowTimesDesc.slice(0, 5));
    assert(rowTimesDesc.length > 0, "Should render job date cells");
    for (let i = 0; i < rowTimesDesc.length - 1; i++) {
      const a = new Date(rowTimesDesc[i]).getTime();
      const b = new Date(rowTimesDesc[i + 1]).getTime();
      assert(a >= b, `Row ${i} (${rowTimesDesc[i]}) should be >= row ${i + 1} (${rowTimesDesc[i + 1]})`);
    }

    // Switch to Oldest First
    await page.select("#select-sort-jobs", "date:asc");
    await new Promise((r) => setTimeout(r, 300));
    const rowTimesAsc = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("#jobs-container tbody tr td[title]"))
        .map((td) => td.getAttribute("title"))
        .filter((t) => /^\d{4}-\d{2}-\d{2}T/.test(t || ""));
    });
    console.log("First 5 timestamps (oldest first):", rowTimesAsc.slice(0, 5));
    for (let i = 0; i < rowTimesAsc.length - 1; i++) {
      const a = new Date(rowTimesAsc[i]).getTime();
      const b = new Date(rowTimesAsc[i + 1]).getTime();
      assert(a <= b, `Row ${i} (${rowTimesAsc[i]}) should be <= row ${i + 1} (${rowTimesAsc[i + 1]})`);
    }

    console.log("✅ Jobs New-to-Old & Old-to-New sorting verified!");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
