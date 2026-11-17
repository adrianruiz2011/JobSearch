import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ARTIFACT_DIR = "/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052";

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,920"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 920 });

    page.on('console', msg => console.log('PAGE LOG:', msg.text()));

    console.log("Navigating to http://10.0.0.132:3000/#jobs...");
    await page.goto("http://10.0.0.132:3000/#jobs", { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 1000));

    // Log in with primary_user credentials
    console.log("Logging in via API...");
    const loginOk = await page.evaluate(async () => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: 'primary_user', secret: '2026' })
        });
        const data = await res.json();
        return data.success;
      } catch (e) {
        return false;
      }
    });
    console.log("Login success:", loginOk);

    // Reload page to boot cleanly with session cookie
    console.log("Reloading page with session cookie...");
    await page.goto("http://10.0.0.132:3000/#jobs", { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 2000));

    // Switch to ALL tab so all evaluated jobs are visible
    console.log("Switching to ALL tab...");
    await page.evaluate(() => {
      if (typeof switchMenuTab === 'function') switchMenuTab('jobs');
      if (typeof filterStatus === 'function') filterStatus('ALL');
    });
    await new Promise((r) => setTimeout(r, 1500));

    // Inspect the Collins job in the table
    const collinsData = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#jobs-container tbody tr, #jobs-table-body tr'));
      let targetRowText = null;
      let targetWorkplace = null;
      let targetLocation = null;

      for (const r of rows) {
        const text = r.textContent || '';
        if (text.includes('Manufacturing Engineering Manager (Onsite)')) {
          targetRowText = text.replace(/\s+/g, ' ').trim();
          // Find the workplace badge/cell
          const cells = Array.from(r.querySelectorAll('td'));
          for (const c of cells) {
            const cText = c.textContent?.trim() || '';
            if (cText === 'On-site' || cText === 'Remote' || cText === 'Hybrid') {
              targetWorkplace = cText;
            }
            if (cText.includes('San Marcos')) {
              targetLocation = cText;
            }
          }
          break;
        }
      }

      return {
        rowsFound: rows.length,
        hasCollins: Boolean(targetRowText),
        targetRowText,
        targetWorkplace,
        targetLocation
      };
    });

    console.log("Collins Aerospace Job Verification (ALL View):", collinsData);

    // Take screenshot of #jobs view showing Collins with On-site
    await page.screenshot({
      path: `${ARTIFACT_DIR}/verified_job_workplace_onsite_table.png`,
      fullPage: false
    });
    console.log("Saved verified_job_workplace_onsite_table.png");

    // Click on Remote filter
    console.log("Testing Remote Quick Filter (clicking btn-filter-remote)...");
    await page.evaluate(() => {
      const remoteBtn = document.getElementById('btn-filter-remote');
      if (remoteBtn) remoteBtn.click();
    });
    await new Promise((r) => setTimeout(r, 1000));

    const remoteFilterCheck = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#jobs-container tbody tr, #jobs-table-body tr'));
      const containsCollins = rows.some(r => r.textContent?.includes('Manufacturing Engineering Manager (Onsite)'));
      return {
        containsCollins,
        visibleRowCount: rows.length
      };
    });
    console.log("Remote filter check (Collins should NOT be present in Remote list):", remoteFilterCheck);

    await page.screenshot({
      path: `${ARTIFACT_DIR}/verified_job_workplace_remote_filter_excludes_onsite.png`,
      fullPage: false
    });
    console.log("Saved verified_job_workplace_remote_filter_excludes_onsite.png");

    // Click Reset
    console.log("Resetting filters...");
    await page.evaluate(() => {
      const resetBtn = document.getElementById('btn-clear-target-filters');
      if (resetBtn) resetBtn.click();
    });
    await new Promise((r) => setTimeout(r, 1000));

    // Open Job Details / Pitch Modal for Collins
    console.log("Opening pitch modal for Collins Aerospace (4482168596)...");
    await page.evaluate(() => {
      if (typeof openPitchModal === 'function') openPitchModal('4482168596');
    });
    await new Promise((r) => setTimeout(r, 1000));

    const modalData = await page.evaluate(() => {
      const modal = document.getElementById('pitch-modal');
      const isVisible = modal && !modal.classList.contains('hidden');
      const modalTitle = document.getElementById('modal-title')?.textContent;
      const modalSubtitle = document.getElementById('modal-subtitle')?.textContent;
      return {
        isVisible,
        modalTitle,
        modalSubtitle
      };
    });
    console.log("Job Pitch Modal Check:", modalData);

    await page.screenshot({
      path: `${ARTIFACT_DIR}/verified_job_modal_onsite.png`,
      fullPage: false
    });
    console.log("Saved verified_job_modal_onsite.png");

  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error("Verification failed:", err);
  process.exit(1);
});
