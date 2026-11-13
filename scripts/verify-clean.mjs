import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ARTIFACT_DIR = "/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052";

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,920"],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 920 });

  console.log("Navigating to http://10.0.0.132:3000...");
  await page.goto("http://10.0.0.132:3000", { waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 1000));

  // Log in with primary_user and PIN 2026 if login screen is visible
  await page.evaluate(() => {
    const idInput = document.getElementById("login-identifier");
    const secInput = document.getElementById("login-secret");
    if (idInput && secInput && window.handleLoginSubmit) {
      idInput.value = "primary_user";
      secInput.value = "2026";
      window.handleLoginSubmit();
    }
  });

  await new Promise((r) => setTimeout(r, 2000));

  // 1. Dashboard Page
  await page.evaluate(() => {
    if (window.switchMenuTab) window.switchMenuTab("dashboard");
  });
  await new Promise((r) => setTimeout(r, 1000));
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_clean_dashboard.png` });
  console.log("Saved verified_clean_dashboard.png");

  // Read KPI texts from Dashboard
  const dashboardMetrics = await page.evaluate(() => {
    return {
      kpiCompanies: document.getElementById("stat-kpi-companies")?.textContent?.trim(),
      kpiJobs: document.getElementById("stat-kpi-jobs")?.textContent?.trim(),
      kpiApps: document.getElementById("stat-kpi-applications")?.textContent?.trim(),
      kpiMatches: document.getElementById("stat-kpi-matches")?.textContent?.trim(),
      cpCompaniesVal: document.getElementById("cp-companies-val")?.textContent?.trim(),
      cpJobsVal: document.getElementById("cp-jobs-val")?.textContent?.trim(),
      cpAppliedVal: document.getElementById("cp-applied-val")?.textContent?.trim(),
    };
  });
  console.log("Dashboard Metrics:", dashboardMetrics);

  // 2. Companies Page
  await page.evaluate(() => {
    if (window.switchMenuTab) window.switchMenuTab("companies");
  });
  await new Promise((r) => setTimeout(r, 1000));
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_clean_companies.png` });
  console.log("Saved verified_clean_companies.png");

  // 3. Applications Page
  await page.evaluate(() => {
    if (window.switchMenuTab) window.switchMenuTab("applications");
  });
  await new Promise((r) => setTimeout(r, 1000));
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_clean_applications.png` });
  console.log("Saved verified_clean_applications.png");

  // 4. Jobs Page
  await page.evaluate(() => {
    if (window.switchMenuTab) window.switchMenuTab("jobs");
  });
  await new Promise((r) => setTimeout(r, 1000));
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_clean_jobs.png` });
  console.log("Saved verified_clean_jobs.png");

  await browser.close();
  console.log("All verifications complete!");
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});

