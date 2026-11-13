import puppeteer from 'puppeteer-core';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ARTIFACT_DIR = '/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052';

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,920'],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 920 });

  console.log('Navigating to http://10.0.0.132:3000/#dashboard...');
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

  // 1. Capture Dashboard with Cron Badge
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_dashboard_cron_badge.png` });
  console.log('Saved verified_dashboard_cron_badge.png');

  // 2. Open Sprint Config Modal
  await page.evaluate(() => {
    if (window.openSprintConfigModal) window.openSprintConfigModal();
  });
  await new Promise(r => setTimeout(r, 1000));
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_sprint_config_modal_cron_queue.png` });
  console.log('Saved verified_sprint_config_modal_cron_queue.png');

  // 3. Test changing interval to 4h and then back to 8h
  await page.evaluate(async () => {
    if (window.selectSchedulerInterval) await window.selectSchedulerInterval(4);
  });
  await new Promise(r => setTimeout(r, 1000));

  await page.evaluate(async () => {
    if (window.selectSchedulerInterval) await window.selectSchedulerInterval(8);
  });
  await new Promise(r => setTimeout(r, 1000));

  // Read telemetry text
  const schedulerTelemetry = await page.evaluate(() => {
    return {
      cronBadge: document.getElementById('cron-schedule-badge')?.textContent?.trim(),
      nextRun: document.getElementById('sched-next-run')?.textContent?.trim(),
      queueBadge: document.getElementById('sched-queue-badge')?.textContent?.trim(),
    };
  });
  console.log('Scheduler Telemetry:', schedulerTelemetry);

  await browser.close();
  console.log('Verification finished successfully!');
}

main().catch(err => {
  console.error('Verification failed:', err);
  process.exit(1);
});

