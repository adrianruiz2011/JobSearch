import puppeteer from 'puppeteer-core';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ARTIFACT_DIR = '/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052';

async function main() {
  // 1. Manually enqueue a test sprint via API to verify UI queue rendering
  const enqRes = await fetch('http://10.0.0.132:3000/api/sprint/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileKey: 'primary_user', maxJobs: 5, timeframeDays: 7 })
  });
  console.log('Sprint start response status:', enqRes.status);

  // If that started or queued, try to trigger another one to test queueing!
  const secondRes = await fetch('http://10.0.0.132:3000/api/sprint/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileKey: 'primary_user', maxJobs: 5, timeframeDays: 7 })
  });
  const secondData = await secondRes.json();
  console.log('Second sprint trigger response (should be queued):', secondData);

  // Check queue via API
  const qRes = await fetch('http://10.0.0.132:3000/api/sprint/queue');
  const qData = await qRes.json();
  console.log('Queue data from server:', qData);

  // Now capture browser UI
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

  // Capture Dashboard showing running sprint + queue badge
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_dashboard_with_running_sprint_and_queue.png` });
  console.log('Saved verified_dashboard_with_running_sprint_and_queue.png');

  // Open modal to see queue list
  await page.evaluate(() => {
    if (window.openSprintConfigModal) window.openSprintConfigModal();
  });
  await new Promise(r => setTimeout(r, 1000));
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_modal_with_queue_list.png` });
  console.log('Saved verified_modal_with_queue_list.png');

  // Stop sprint and clear queue to leave clean state
  await fetch('http://10.0.0.132:3000/api/sprint/stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clearQueue: true })
  });
  console.log('Cleaned up test sprint and cleared queue.');

  await browser.close();
}

main().catch(err => {
  console.error('Queue test failed:', err);
  process.exit(1);
});

