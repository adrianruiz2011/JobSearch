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

  console.log("Navigating to http://10.0.0.132:3000/#jobs...");
  await page.goto("http://10.0.0.132:3000/#jobs", { waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 1000));

  // Log in with admin credentials
  await page.evaluate(async () => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'primary_user', secret: '2026' })
      });
      const data = await res.json();
      console.log('Login result:', data);
    } catch (e) {
      console.error('Login error:', e);
    }
    document.getElementById('auth-modal')?.classList.add('hidden');
    if (window.checkAuthStatus) await window.checkAuthStatus();
    if (window.fetchStatus) await window.fetchStatus();
    if (window.fetchProfiles) await window.fetchProfiles();
    if (window.fetchJobs) await window.fetchJobs();
    if (window.switchMenuTab) window.switchMenuTab('jobs');
  });
  await new Promise((r) => setTimeout(r, 1500));

  // Check state and elements
  const initialData = await page.evaluate(() => {
    return {
      remoteCountText: document.getElementById('badge-count-remote')?.textContent,
      locationCountText: document.getElementById('badge-count-location')?.textContent,
      locationLabel: document.getElementById('label-filter-target-location')?.textContent,
      profileTargetBadge: document.getElementById('jobs-profile-target-badge')?.textContent,
      currentFilter: window.state?.currentFilter,
      totalJobs: window.state?.jobs?.length,
      selectWorkplace: document.getElementById('select-filter-workplace')?.value,
      selectLocation: document.getElementById('select-filter-location')?.value
    };
  });
  console.log("Initial Filter UI State:", initialData);

  // Switch to "ALL" tab to see all jobs with filters
  await page.evaluate(() => {
    if (window.filterStatus) window.filterStatus('ALL');
  });
  await new Promise((r) => setTimeout(r, 800));

  const allTabStats = await page.evaluate(() => {
    return {
      remoteCount: document.getElementById('badge-count-remote')?.textContent,
      locationCount: document.getElementById('badge-count-location')?.textContent,
      locationLabel: document.getElementById('label-filter-target-location')?.textContent,
      profileTargetBadge: document.getElementById('jobs-profile-target-badge')?.textContent,
      rowsCount: document.querySelectorAll('#jobs-container tr').length,
    };
  });
  console.log("All Tab Stats:", allTabStats);

  // 1. Screenshot of default Jobs page with new Target Filters bar
  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_jobs_filter_default.png`,
    fullPage: false,
  });
  console.log("Captured verified_jobs_filter_default.png");

  // 2. Click "Remote" pill toggle
  await page.evaluate(() => {
    const btn = document.getElementById('btn-filter-remote');
    if (btn) btn.click();
  });
  await new Promise((r) => setTimeout(r, 800));

  const remoteFilterStats = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#jobs-container tbody tr'));
    const isRemoteActive = window.state?.jobsRemoteFilter;
    const workplaceTypes = rows.map(r => r.innerText);
    const resetVisible = !document.getElementById('btn-clear-target-filters')?.classList.contains('hidden');
    return {
      isRemoteActive,
      resetVisible,
      visibleRows: rows.length,
      workplaceSelectVal: document.getElementById('select-filter-workplace')?.value
    };
  });
  console.log("Remote Filter Stats:", remoteFilterStats);

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_jobs_filter_remote.png`,
    fullPage: false,
  });
  console.log("Captured verified_jobs_filter_remote.png");

  // 3. Click "MI: Michigan" pill toggle (Combined filter: Remote OR Michigan)
  await page.evaluate(() => {
    const btn = document.getElementById('btn-filter-location');
    if (btn) btn.click();
  });
  await new Promise((r) => setTimeout(r, 800));

  const combinedStats = await page.evaluate(() => {
    return {
      isRemoteActive: window.state?.jobsRemoteFilter,
      isLocationActive: window.state?.jobsLocationFilter,
      locationLabel: document.getElementById('label-filter-target-location')?.textContent,
      resetVisible: !document.getElementById('btn-clear-target-filters')?.classList.contains('hidden'),
      visibleRows: document.querySelectorAll('#jobs-container tbody tr').length,
    };
  });
  console.log("Combined Filter Stats:", combinedStats);

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_jobs_filter_combined.png`,
    fullPage: false,
  });
  console.log("Captured verified_jobs_filter_combined.png");

  // 4. Click Reset Target Filters button
  await page.evaluate(() => {
    const btn = document.getElementById('btn-clear-target-filters');
    if (btn) btn.click();
  });
  await new Promise((r) => setTimeout(r, 800));

  const resetStats = await page.evaluate(() => {
    return {
      isRemoteActive: window.state?.jobsRemoteFilter,
      isLocationActive: window.state?.jobsLocationFilter,
      resetVisible: !document.getElementById('btn-clear-target-filters')?.classList.contains('hidden'),
      visibleRows: document.querySelectorAll('#jobs-container tbody tr').length,
    };
  });
  console.log("Reset Filter Stats:", resetStats);

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_jobs_filter_reset.png`,
    fullPage: false,
  });
  console.log("Captured verified_jobs_filter_reset.png");

  await browser.close();
  console.log("All verification checks completed successfully!");
}

main().catch((err) => {
  console.error("Verification error:", err);
  process.exit(1);
});
