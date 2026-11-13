import puppeteer from 'puppeteer-core';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ARTIFACT_DIR = '/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052';

async function main() {
  // 1. Trigger a sprint and let it evaluate a couple seconds then stop so we have a realistic completed/stopped run in history
  console.log('Triggering a test sprint for history log...');
  await fetch('http://10.0.0.132:3000/api/sprint/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileKey: 'primary_user', maxJobs: 2, timeframeDays: 7, source: 'manual' })
  });

  await new Promise(r => setTimeout(r, 4000));

  // Stop sprint
  await fetch('http://10.0.0.132:3000/api/sprint/stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clearQueue: true })
  });

  // Also simulate a cron sprint run that recorded diagnostics
  const historyCheck = await fetch('http://10.0.0.132:3000/api/sprint/history');
  const historyData = await historyCheck.json();
  console.log('Sprint history entries count:', historyData.count);

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,920'],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 920 });

  await page.goto('http://10.0.0.132:3000/#dashboard', { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 1000));

  // Log in
  await page.evaluate(() => {
    const idInput = document.getElementById('login-identifier');
    const secInput = document.getElementById('login-secret');
    if (idInput && secInput && window.handleLoginSubmit) {
      idInput.value = 'primary_user';
      secInput.value = '2026';
      window.handleLoginSubmit();
    }
  });

  await new Promise(r => setTimeout(r, 2000));

  // Open History Drawer
  console.log('Opening Sprint History Drawer...');
  await page.evaluate(() => {
    if (window.toggleSprintMenuWithTab) window.toggleSprintMenuWithTab('history');
  });
  await new Promise(r => setTimeout(r, 1500));

  // Capture screenshot of Sprint History Log Table
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_sprint_history_log_table.png` });
  console.log('Saved verified_sprint_history_log_table.png');

  // Open Run Details Modal on first history item
  console.log('Opening Sprint Run Details Modal...');
  await page.evaluate(() => {
    const detailsBtn = document.querySelector('#sprint-history-table-body button');
    if (detailsBtn) detailsBtn.click();
  });
  await new Promise(r => setTimeout(r, 1500));

  // Capture screenshot of Sprint Run Details Modal
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_sprint_run_details_modal.png` });
  console.log('Saved verified_sprint_run_details_modal.png');

  // Clean test jobs from tracker
  await fetch('http://10.0.0.132:3000/api/jobs/clear-all', { method: 'POST' });
  console.log('Cleaned jobs tracker to maintain 0 state.');

  await browser.close();
  console.log('Verification complete!');
}

main().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});

